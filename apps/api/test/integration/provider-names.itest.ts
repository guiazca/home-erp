/**
 * Provider names are unique per household, ignoring case, also in parallel
 * (CON-007). Real PostgreSQL, synthetic data only.
 */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const providers = new ProvidersService(prisma);
const ROUNDS = 10;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const household = async () => (await makeHousehold(prisma, 'CON-007')).householdId;
const namesOf = async (householdId: string, name: string) =>
  (await prisma.provider.findMany({ where: { householdId } })).filter((p) => p.name.toLowerCase() === name.toLowerCase());

function expectOneConflict(results: PromiseSettledResult<unknown>[]) {
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  expect(rejected).toHaveLength(results.length - 1);
  for (const r of rejected) expect(r.reason).toBeInstanceOf(ConflictException);
}

describe('provider names in parallel (CON-007)', () => {
  it('two creations that differ only in case: one provider', async () => {
    const h = await household();
    for (let round = 0; round < ROUNDS; round++) {
      const name = `Acme ${round}`;
      expectOneConflict(await Promise.allSettled([name, name.toUpperCase()].map((n) => providers.create(h, { name: n }))));
      expect(await namesOf(h, name)).toHaveLength(1);
    }
  });

  it('two renames to the same name: one wins', async () => {
    const h = await household();
    for (let round = 0; round < ROUNDS; round++) {
      const a = await providers.create(h, { name: `A ${round}` });
      const b = await providers.create(h, { name: `B ${round}` });
      const name = `Novo ${round}`;
      expectOneConflict(
        await Promise.allSettled([providers.update(h, a.id, { name }), providers.update(h, b.id, { name: name.toUpperCase() })]),
      );
      expect(await namesOf(h, name)).toHaveLength(1);
    }
  });

  it('a creation against a rename to the same name: one wins', async () => {
    const h = await household();
    for (let round = 0; round < ROUNDS; round++) {
      const a = await providers.create(h, { name: `Antigo ${round}` });
      const name = `Alvo ${round}`;
      expectOneConflict(await Promise.allSettled([providers.create(h, { name }), providers.update(h, a.id, { name: name.toUpperCase() })]));
      expect(await namesOf(h, name)).toHaveLength(1);
    }
  });

  it('another household neither blocks a name nor reaches a provider', async () => {
    const [mine, other] = [await household(), await household()];
    const theirs = await providers.create(other, { name: 'Partilhado' });
    await expect(providers.create(mine, { name: 'PARTILHADO' })).resolves.toBeDefined();
    await expect(providers.update(mine, theirs.id, { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
    expect((await prisma.provider.findUniqueOrThrow({ where: { id: theirs.id } })).isActive).toBe(true);
    expect(await prisma.auditEvent.count({ where: { entityId: theirs.id, householdId: mine } })).toBe(0);
  });

  it('duplicates already stored are left alone and can still be archived', async () => {
    const h = await household();
    await providers.create(h, { name: 'Dobrado' });
    const second = await prisma.provider.create({ data: { id: newId(), householdId: h, name: 'DOBRADO' } });
    await providers.update(h, second.id, { isActive: false });
    expect((await namesOf(h, 'dobrado')).map((p) => p.name).sort()).toEqual(['DOBRADO', 'Dobrado']);
  });
});

describe('audit action of a provider change', () => {
  it('two archivals in parallel: one "archived", the other "updated"', async () => {
    const h = await household();
    for (let round = 0; round < ROUNDS; round++) {
      const { id } = await providers.create(h, { name: `Arquivo ${round}` });
      await Promise.all([providers.update(h, id, { isActive: false }), providers.update(h, id, { isActive: false })]);
      const events = await prisma.auditEvent.findMany({ where: { entityId: id, action: { not: 'provider.created' } } });
      expect(events.map((e) => e.action).sort()).toEqual(['provider.archived', 'provider.updated']);
    }
  });
});
