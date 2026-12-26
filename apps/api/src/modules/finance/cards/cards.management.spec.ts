import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CardsService } from './cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const OTHER = '00000000-0000-4000-8000-00000000000b';
const CARD = '00000000-0000-4000-8000-0000000000c1';
const ACC = '00000000-0000-4000-8000-0000000000c2';
const PAY = '00000000-0000-4000-8000-0000000000c3';

function make(card: { status: string; householdId: string }, pay?: { status: string; kind: string }) {
  const tx = {
    card: {
      findFirst: vi.fn(() => null),
      update: vi.fn((_a: { data: Record<string, unknown> }) => ({})),
      updateMany: vi.fn((_a: { where: Record<string, unknown> }) => ({ count: 1 })),
    },
    financialAccount: { update: vi.fn() },
    $queryRaw: vi.fn(),
    auditEvent: { create: vi.fn() },
  };
  const prisma = {
    card: {
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        where.householdId === card.householdId ? { id: CARD, accountId: ACC, paymentAccountId: null, status: card.status } : null,
      ),
    },
    financialAccount: { findFirst: vi.fn(() => pay ?? null) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { service: new CardsService(prisma as unknown as PrismaService), tx };
}

describe('Cards: edit, archive, reactivate', () => {
  it('archives the card and its liability account together, with audit', async () => {
    const { service, tx } = make({ status: 'ACTIVE', householdId: H });
    await service.archive(H, CARD);
    // The card write is scoped to the household and to this card, not only issued.
    expect(tx.card.updateMany.mock.calls[0]![0].where).toMatchObject({ id: CARD, householdId: H });
    expect(tx.financialAccount.update.mock.calls[0]![0]).toMatchObject({ where: { id: ACC }, data: { status: 'ARCHIVED' } });
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('card.archived');
  });

  it('reactivates an archived card and its account', async () => {
    const { service, tx } = make({ status: 'ARCHIVED', householdId: H });
    await service.reactivate(H, CARD);
    expect(tx.financialAccount.update.mock.calls[0]![0].data.status).toBe('ACTIVE');
  });

  it('refuses to archive an already archived card', async () => {
    const { service, tx } = make({ status: 'ARCHIVED', householdId: H });
    await expect(service.archive(H, CARD)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.card.updateMany).not.toHaveBeenCalled();
  });

  it("cannot touch another household's card (isolation)", async () => {
    const { service, tx } = make({ status: 'ACTIVE', householdId: H });
    await expect(service.archive(OTHER, CARD)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update(OTHER, CARD, { name: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.card.updateMany).not.toHaveBeenCalled();
    expect(tx.card.update).not.toHaveBeenCalled();
  });

  it('edits only safe fields: never closing/due day, currency or statements', async () => {
    const { service, tx } = make({ status: 'ACTIVE', householdId: H });
    await service.update(H, CARD, { name: ' Visa Nova ', creditLimit: '2500.00' });
    const data: Record<string, unknown> = tx.card.update.mock.calls[0]![0].data;
    expect(
      Object.keys(data)
        .filter((k) => data[k] !== undefined)
        .sort(),
    ).toEqual(['creditLimit', 'name']);
    expect(tx.financialAccount.update.mock.calls[0]![0].data.name).toBe('Visa Nova');
    expect(tx.auditEvent.create.mock.calls[0]![0].data.changedFields).toEqual(['name', 'creditLimit']);
  });

  it('rejects an archived payment account', async () => {
    const { service, tx } = make({ status: 'ACTIVE', householdId: H }, { status: 'ARCHIVED', kind: 'ASSET' });
    await expect(service.update(H, CARD, { paymentAccountId: PAY })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.card.update).not.toHaveBeenCalled();
  });
});
