/**
 * Inbox: uncategorized transactions must all be reviewed, not only the first 50
 * the database happens to return. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const recurring = new RecurringService(prisma);
const inbox = new InboxService(prisma, recurring);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const TOTAL = 60;

/** Seeds TOTAL expenses with no posting category, all in the household. */
async function seedUncategorized(householdId: string, count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId());
  await prisma.transaction.createMany({
    data: ids.map((id, i) => ({
      id,
      householdId,
      kind: 'EXPENSE' as const,
      status: 'CLEARED' as const,
      description: `Compra sintética ${i}`,
      date: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000),
    })),
  });
  return ids;
}

/** Open UNCATEGORIZED items for the transactions the runChecks query reads first. */
async function openItemsForFirstBatch(householdId: string): Promise<Set<string>> {
  // Same predicate as runChecks, read the way runChecks reads it (no orderBy, take 50).
  const firstBatch = await prisma.transaction.findMany({
    where: {
      householdId,
      status: { not: 'CANCELLED' },
      kind: { in: ['EXPENSE', 'INCOME'] },
      postings: { none: { categoryId: { not: null } } },
    },
    select: { id: true },
    take: 50,
  });
  await prisma.reviewItem.createMany({
    data: firstBatch.map((tx) => ({
      id: newId(),
      householdId,
      kind: 'UNCATEGORIZED' as const,
      severity: 'LOW' as const,
      title: 'Por categorizar (pré-existente)',
      description: 'Item já aberto antes da verificação.',
      subjectType: 'Transaction',
      subjectId: tx.id,
    })),
  });
  return new Set(firstBatch.map((tx) => tx.id));
}

describe('inbox: transações sem categoria', () => {
  it('cria item para as transações além das primeiras 50, quando estas já têm item aberto', async () => {
    const H = await makeHousehold(prisma, 'INBOXPAG');
    const all = await seedUncategorized(H.householdId, TOTAL);
    const alreadyFlagged = await openItemsForFirstBatch(H.householdId);
    const notFlagged = all.filter((id) => !alreadyFlagged.has(id));
    expect(notFlagged).toHaveLength(TOTAL - 50);

    await inbox.runChecks(H.householdId);

    const created = await prisma.reviewItem.findMany({
      where: { householdId: H.householdId, kind: 'UNCATEGORIZED', subjectId: { in: notFlagged }, status: 'OPEN' },
      select: { subjectId: true },
    });
    expect(new Set(created.map((c) => c.subjectId))).toEqual(new Set(notFlagged));
  });

  it('não duplica item para transação que já tem item aberto ou adiado', async () => {
    const H = await makeHousehold(prisma, 'INBOXDUP');
    const all = await seedUncategorized(H.householdId, TOTAL);
    const alreadyFlagged = await openItemsForFirstBatch(H.householdId);

    await inbox.runChecks(H.householdId);
    await inbox.runChecks(H.householdId);

    const perTx = await prisma.reviewItem.groupBy({
      by: ['subjectId'],
      where: { householdId: H.householdId, kind: 'UNCATEGORIZED', subjectId: { in: all }, status: { in: ['OPEN', 'SNOOZED'] } },
      _count: { _all: true },
    });
    expect(perTx).toHaveLength(TOTAL);
    expect(perTx.every((g) => g._count._all === 1)).toBe(true);
    expect(alreadyFlagged.size).toBe(50);
  });

  it('isolamento: transações de outro household nunca geram itens neste household', async () => {
    const A = await makeHousehold(prisma, 'INBOXISO_A');
    const B = await makeHousehold(prisma, 'INBOXISO_B');
    const otherIds = await seedUncategorized(B.householdId, TOTAL);

    await inbox.runChecks(A.householdId);

    const leaked = await prisma.reviewItem.count({
      where: { householdId: A.householdId, subjectId: { in: otherIds } },
    });
    expect(leaked).toBe(0);
  });

  it('cria no máximo 200 itens por verificação', async () => {
    const H = await makeHousehold(prisma, 'INBOXCAP');
    await seedUncategorized(H.householdId, 250);

    await inbox.runChecks(H.householdId);

    const created = await prisma.reviewItem.count({ where: { householdId: H.householdId, kind: 'UNCATEGORIZED' } });
    expect(created).toBe(200);
  });

  it('com o limite, os itens vão para as 200 transações mais recentes', async () => {
    const H = await makeHousehold(prisma, 'INBOXORDER');
    await seedUncategorized(H.householdId, 250);

    await inbox.runChecks(H.householdId);

    const newest = await prisma.transaction.findMany({
      where: { householdId: H.householdId },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 200,
      select: { id: true },
    });
    const flagged = await prisma.reviewItem.findMany({
      where: { householdId: H.householdId, kind: 'UNCATEGORIZED' },
      select: { subjectId: true },
    });
    expect(new Set(flagged.map((f) => f.subjectId))).toEqual(new Set(newest.map((t) => t.id)));
  });

  it('verificações seguidas cobrem tudo e não duplicam', async () => {
    const H = await makeHousehold(prisma, 'INBOXRERUN');
    const ids = await seedUncategorized(H.householdId, 250);

    await inbox.runChecks(H.householdId);
    await inbox.runChecks(H.householdId);

    const perTx = await prisma.reviewItem.groupBy({
      by: ['subjectId'],
      where: { householdId: H.householdId, kind: 'UNCATEGORIZED', subjectId: { in: ids } },
      _count: { _all: true },
    });
    expect(perTx).toHaveLength(250);
    expect(perTx.every((g) => g._count._all === 1)).toBe(true);
  });
});
