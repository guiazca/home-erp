/**
 * Supplier history: the audit trail of one supplier, newest first, names of the
 * changed fields only, and household isolation. Real PostgreSQL, synthetic data only.
 */
import { NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const providers = new ProvidersService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const household = async () => (await makeHousehold(prisma, 'PRV-HIST')).householdId;

describe('supplier history', () => {
  it('lists creation, edits, archive and reactivation, newest first, with field names only', async () => {
    const h = await household();
    const created = await providers.create(h, { name: 'Fornecedor Histórico' });
    await providers.update(h, created.id, { name: 'Fornecedor Renomeado', notes: 'segredo de teste' });
    await providers.update(h, created.id, { isActive: false });
    await providers.update(h, created.id, { isActive: true });

    const page = await providers.history(h, created.id);
    expect(page.nextCursor).toBeNull();
    expect(page.items.map((e) => e.action)).toEqual(['provider.reactivated', 'provider.archived', 'provider.updated', 'provider.created']);
    expect(page.items[2]!.changedFields.sort()).toEqual(['name', 'notes']);
    expect(page.items[1]!.changedFields).toEqual(['isActive']);
    // Values never leave the server: only the names of the fields.
    expect(JSON.stringify(page)).not.toContain('segredo de teste');
    expect(JSON.stringify(page)).not.toContain('Fornecedor Renomeado');
  });

  it('a form that resends unchanged values records only the field that really changed', async () => {
    const h = await household();
    const created = await providers.create(h, { name: 'Fornecedor Reenvio', serviceType: 'Internet', country: 'PT', notes: 'nota' });
    // Como um formulário completo: todos os campos, sem alteração exceto as notas.
    // O país em minúsculas normaliza para o valor já guardado, por isso não conta.
    await providers.update(h, created.id, {
      name: 'Fornecedor Reenvio',
      serviceType: 'Internet',
      country: 'pt',
      notes: ' nota ',
      isActive: true,
    });
    await providers.update(h, created.id, { name: 'Fornecedor Reenvio', serviceType: 'Internet', country: 'PT', notes: 'nota nova' });
    // Uma gravação sem nenhuma alteração regista a edição, sem campos.
    await providers.update(h, created.id, {
      name: 'Fornecedor Reenvio',
      serviceType: 'Internet',
      country: 'PT',
      notes: 'nota nova',
      isActive: true,
    });

    const page = await providers.history(h, created.id);
    expect(page.items.map((e) => e.action)).toEqual(['provider.updated', 'provider.updated', 'provider.updated', 'provider.created']);
    expect(page.items[0]!.changedFields).toEqual([]);
    expect(page.items[1]!.changedFields).toEqual(['notes']);
    expect(page.items[2]!.changedFields).toEqual([]);
  });

  it('pages through the events with a cursor and no event is repeated or lost', async () => {
    const h = await household();
    const created = await providers.create(h, { name: 'Muitas Alterações' });
    for (let i = 0; i < 4; i++) await providers.update(h, created.id, { notes: `nota ${i}` });

    const first = await providers.history(h, created.id, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await providers.history(h, created.id, { limit: 2, cursor: first.nextCursor! });
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).not.toBeNull();
    const third = await providers.history(h, created.id, { limit: 2, cursor: second.nextCursor! });
    expect(third.items).toHaveLength(1);
    expect(third.nextCursor).toBeNull();

    const all = [...first.items, ...second.items, ...third.items];
    expect(all).toHaveLength(5);
    expect(all.map((e) => e.action)).toEqual([
      'provider.updated',
      'provider.updated',
      'provider.updated',
      'provider.updated',
      'provider.created',
    ]);
    const times = all.map((e) => e.occurredAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('refuses a supplier of another household, and a cursor of another household reveals nothing', async () => {
    const mine = await household();
    const theirs = await household();
    const foreign = await providers.create(theirs, { name: 'De Outra Casa' });
    const own = await providers.create(mine, { name: 'Minha Casa' });
    await providers.update(mine, own.id, { notes: 'mais uma' });

    await expect(providers.history(mine, foreign.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(providers.history(mine, newId())).rejects.toBeInstanceOf(NotFoundException);

    const foreignEvents = await prisma.auditEvent.findMany({ where: { householdId: theirs, entityId: foreign.id } });
    const crossCursor = await providers.history(mine, own.id, { cursor: foreignEvents[0]!.id });
    expect(crossCursor).toEqual({ items: [], nextCursor: null });
  });
});
