/** FIN-005 and PRF-007: the cursor of the transaction list. Synthetic data only. */
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { TransactionsService } from '../../src/modules/finance/transactions/transactions.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions, ledger, cards, refunds } = connect();
// A second client that reports the SQL it sends.
const logged = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
const queries: string[] = [];
logged.$on('query', (e) => queries.push(e.query));

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await logged.$disconnect();
  await prisma.$disconnect();
});

const TOTAL = 12;

/** Every movement has the same civil date and the same creation instant. */
async function tiedMovements() {
  const H = await makeHousehold(prisma, 'FIN005');
  const h = H.householdId;
  const accountId = (await accounts.create(h, { name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;
  const ids: string[] = [];
  for (let i = 0; i < TOTAL; i++) {
    const created = await transactions.createExpense(h, {
      accountId,
      categoryId: H.expenseCategoryId,
      amount: '1.00',
      currency: 'EUR',
      date: new Date('2026-03-10T00:00:00.000Z'),
      description: `line ${i}`,
    });
    ids.push(created.id);
  }
  await prisma.transaction.updateMany({ where: { householdId: h }, data: { createdAt: new Date('2026-03-10T12:00:00.000Z') } });
  // Rewrites some rows, so that their physical order no longer follows creation.
  for (const id of ids.filter((_, i) => i % 3 === 0)) {
    await prisma.transaction.update({ where: { id }, data: { notes: 'rewritten' } });
  }
  return { h, ids };
}

async function walk(householdId: string, limit: number) {
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page <= TOTAL; page++) {
    const result = await transactions.list(householdId, { role: 'OWNER', personId: null }, { limit, cursor });
    seen.push(...result.items.map((t) => t.id));
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return seen;
}

describe('the cursor of the transaction list with tied rows (FIN-005)', () => {
  it.each([1, 2, 5])('returns every movement exactly once with limit=%i, in a stable order', async (limit) => {
    const { h, ids } = await tiedMovements();
    // The id breaks the tie, descending like the other sort keys.
    expect(await walk(h, limit)).toEqual([...ids].sort().reverse());
  });

  it('another household gets none of these rows, even with their cursor', async () => {
    const { ids } = await tiedMovements();
    const other = await makeHousehold(prisma, 'FIN005-B');
    expect((await transactions.list(other.householdId, { role: 'OWNER', personId: null }, { limit: 5, cursor: ids[5] })).items).toEqual([]);
  });
});

describe('the cursor row leaves the filter between two pages (FIN-005)', () => {
  const ordered = (ids: string[]) => [...ids].sort().reverse();
  const page = async (householdId: string, filters: { limit: number; cursor?: string; categoryId?: string }) => {
    const result = await transactions.list(householdId, { role: 'OWNER', personId: null }, filters);
    return { ids: result.items.map((t) => t.id), nextCursor: result.nextCursor };
  };

  it.each([1, 5])('a cancelled cursor skips no tied row (limit=%i)', async (limit) => {
    const { h, ids } = await tiedMovements();
    const all = ordered(ids);
    const first = await page(h, { limit });
    await transactions.cancel(h, first.nextCursor!, 'cancelled between pages');

    const second = await page(h, { limit, cursor: first.nextCursor! });
    expect(second.ids).toEqual(all.slice(limit, limit * 2));
  });

  it('a cancelled cursor keeps its place between rows created microseconds apart', async () => {
    const { h, ids } = await tiedMovements();
    // The column keeps microseconds; these rows differ only below the millisecond.
    for (const [i, id] of ids.entries()) {
      await prisma.$executeRaw`UPDATE finance.transactions SET "createdAt" = TIMESTAMPTZ '2026-03-10 12:00:00+00' + ${i} * INTERVAL '1 microsecond' WHERE id = ${id}::uuid AND "householdId" = ${h}::uuid`;
    }
    const newestFirst = [...ids].reverse();
    const first = await page(h, { limit: 5 });
    await transactions.cancel(h, first.nextCursor!, 'cancelled between pages');

    expect((await page(h, { limit: 5, cursor: first.nextCursor! })).ids).toEqual(newestFirst.slice(5, 10));
  });

  it('a cursor that no longer matches the category filter skips no row', async () => {
    const { h, ids } = await tiedMovements();
    const all = ordered(ids);
    const categoryId = (await prisma.category.findFirstOrThrow({ where: { householdId: h, type: 'EXPENSE' } })).id;
    const otherCategoryId = newId();
    await prisma.category.create({ data: { id: otherCategoryId, householdId: h, name: 'Outra', type: 'EXPENSE' } });
    const first = await page(h, { limit: 5, categoryId });
    await transactions.recategorize(h, first.nextCursor!, otherCategoryId);

    expect((await page(h, { limit: 5, categoryId, cursor: first.nextCursor! })).ids).toEqual(all.slice(5, 10));
  });
});

describe('a cursor from another household reveals nothing (FIN-005)', () => {
  it('answers like an unknown cursor, even when the caller has rows around its position', async () => {
    const mine = await tiedMovements();
    const theirs = await tiedMovements();
    // Their rows sit in the middle of mine: older and newer ones surround them.
    for (const [i, id] of mine.ids.entries()) {
      await prisma.transaction.update({ where: { id }, data: { date: new Date(`2026-03-${i < 6 ? '09' : '11'}T00:00:00.000Z`) } });
    }

    const unknown = await transactions.list(mine.h, { role: 'OWNER', personId: null }, { limit: 5, cursor: newId() });
    const foreign = await transactions.list(mine.h, { role: 'OWNER', personId: null }, { limit: 5, cursor: theirs.ids[5] });
    expect(foreign).toEqual({ items: [], nextCursor: null });
    expect(foreign).toEqual(unknown);
  });
});

describe('the cursor limits the rows read from the database (PRF-007)', () => {
  it('sends a LIMIT with the second page', async () => {
    const { h } = await tiedMovements();
    const service = new TransactionsService(logged as never, ledger, cards, refunds);
    const first = await service.list(h, { role: 'OWNER', personId: null }, { limit: 2 });
    queries.length = 0;
    await service.list(h, { role: 'OWNER', personId: null }, { limit: 2, cursor: first.nextCursor! });
    const listQuery = queries.find((q) => /FROM "finance"\."transactions"/.test(q) && /ORDER BY/.test(q));
    expect(listQuery).toMatch(/\bLIMIT\b/);
  });

  it('sends a LIMIT with the page after a cancelled cursor', async () => {
    const { h } = await tiedMovements();
    const service = new TransactionsService(logged as never, ledger, cards, refunds);
    const first = await service.list(h, { role: 'OWNER', personId: null }, { limit: 2 });
    await transactions.cancel(h, first.nextCursor!, 'cancelled between pages');
    queries.length = 0;
    await service.list(h, { role: 'OWNER', personId: null }, { limit: 2, cursor: first.nextCursor! });
    const listQuery = queries.find((q) => /FROM "finance"\."transactions"/.test(q) && /ORDER BY/.test(q));
    expect(listQuery).toMatch(/\bLIMIT\b/);
  });
});
