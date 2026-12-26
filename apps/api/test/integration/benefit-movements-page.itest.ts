/**
 * Paging of a benefit card's movements against a real PostgreSQL. Synthetic data only.
 * The running balance must agree between pages, and the reversible-only view must list
 * every purchase that can still be reversed, across page boundaries.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { newId } from '../../src/shared/id';
import { Prisma } from '@prisma/client';

const { prisma, ledger, accounts } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const VIEWER = { role: 'OWNER' as const, personId: null };

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A card with 8 purchases of 10 on consecutive days, one top-up, and one partial reversal. */
async function seeded(label: string) {
  const H = await makeHousehold(prisma, label);
  const created = await benefits.create(H.householdId, {
    name: `Refeição ${newId().slice(-6)}`,
    currency: 'EUR',
    openingBalance: '100',
    openingBalanceDate: day('2026-01-01'),
  });
  const cardId = created.id;
  const purchases: string[] = [];
  for (let i = 1; i <= 8; i++) {
    const p = await benefits.purchase(H.householdId, cardId, {
      amount: '10',
      categoryId: H.expenseCategoryId,
      date: day(`2026-11-0${i}`),
      description: `Compra ${i}`,
    });
    purchases.push(p.id);
  }
  await benefits.topUp(H.householdId, cardId, { amount: '50', date: day('2026-11-04') });
  await benefits.reverse(H.householdId, cardId, purchases[0]!, { amount: '5', date: day('2026-11-09') });
  return { householdId: H.householdId, cardId, purchases };
}

/** Walks every page of the movements list and returns all rows, in order. */
async function walk(householdId: string, cardId: string, limit: number, reversibleOnly = false) {
  const rows: Array<{ transactionId: string; amount: string; balanceAfter: string | null; reversibleAmount: string }> = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 100; guard++) {
    const page = await benefits.movements(householdId, cardId, VIEWER, { limit, cursor, reversibleOnly });
    rows.push(...page.movements);
    if (!page.nextCursor) return rows;
    cursor = page.nextCursor;
  }
  throw new Error('paging did not finish');
}

describe('benefit card movements, paged', () => {
  it('pages return the same rows and the same running balances as one full page', async () => {
    const S = await seeded('PAGE-1');
    const full = (await benefits.movements(S.householdId, S.cardId, VIEWER, { limit: 200 })).movements;
    const paged = await walk(S.householdId, S.cardId, 3);

    expect(paged.map((r) => r.transactionId)).toEqual(full.map((r) => r.transactionId));
    expect(paged.map((r) => r.balanceAfter)).toEqual(full.map((r) => r.balanceAfter));
    expect(new Set(paged.map((r) => r.transactionId)).size).toBe(paged.length);
  });

  it('the running balance is consistent: each row is the next one plus its own amount', async () => {
    const S = await seeded('PAGE-2');
    const rows = await walk(S.householdId, S.cardId, 2);

    // Newest first: the balance after a row minus its amount is the balance after the older row.
    for (let i = 0; i + 1 < rows.length; i++) {
      const before = new Prisma.Decimal(rows[i]!.balanceAfter!).minus(rows[i]!.amount);
      expect(before.toFixed(6)).toBe(rows[i + 1]!.balanceAfter);
    }
    // The oldest row's balance before it is the opening balance of 100.
    const last = rows[rows.length - 1]!;
    expect(new Prisma.Decimal(last.balanceAfter!).minus(last.amount).toFixed(6)).toBe('100.000000');
    // The newest balance is the card's current balance.
    expect(rows[0]!.balanceAfter).toBe('75.000000');
  });

  it('the reversible-only view lists every purchase that can still be reversed, across pages', async () => {
    const S = await seeded('PAGE-3');
    const all = (await benefits.movements(S.householdId, S.cardId, VIEWER, { limit: 200 })).movements;
    const expected = all.filter((r) => r.reversibleAmount !== '0.000000').map((r) => r.transactionId);

    const paged = await walk(S.householdId, S.cardId, 2, true);

    expect(paged.map((r) => r.transactionId).sort()).toEqual([...expected].sort());
    expect(paged.every((r) => r.balanceAfter === null)).toBe(true);
    // The first purchase was partly reversed: 5 of its 10 can still be reversed.
    const first = paged.find((r) => r.transactionId === all.find((x) => x.description === 'Compra 1')!.transactionId);
    expect(first?.reversibleAmount).toBe('5.000000');
  });

  it('a cursor that is not a movement of this card answers an empty page', async () => {
    const S = await seeded('PAGE-4');
    const page = await benefits.movements(S.householdId, S.cardId, VIEWER, { limit: 5, cursor: newId() });
    expect(page.movements).toEqual([]);
    expect(page.nextCursor).toBeNull();
  });

  it('a cursor from another household answers an empty page', async () => {
    const S = await seeded('PAGE-5');
    const other = await seeded('PAGE-6');
    const foreignCursor = (await benefits.movements(other.householdId, other.cardId, VIEWER, { limit: 1 })).nextCursor;
    expect(foreignCursor).not.toBeNull();
    const page = await benefits.movements(S.householdId, S.cardId, VIEWER, { limit: 5, cursor: foreignCursor! });
    expect(page.movements).toEqual([]);
  });
});
