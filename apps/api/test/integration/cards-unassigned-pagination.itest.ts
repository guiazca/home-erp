/**
 * DE-12 (issue #173): the list of card movements without a statement is paged
 * by cursor and never truncated. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

const { prisma, transactions, cards } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A household with a card, and the card's own account (where unassigned purchases are posted). */
async function cardWorld(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const card = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
  return { ...H, h, card, cardAccount };
}

/**
 * Purchases on the card account that no statement includes. A new purchase is
 * always assigned to its statement, so this is the legacy case (decision C3-B):
 * they are posted normally and then left without a statement, as older data is.
 */
async function postUnassigned(w: Awaited<ReturnType<typeof cardWorld>>, n: number, date = '2026-03-10') {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const created = await transactions.createExpense(w.h, {
      accountId: w.cardAccount,
      categoryId: w.expenseCategoryId,
      amount: '1.00',
      currency: 'EUR',
      date: day(date),
      description: `Compra ${i}`,
    });
    ids.push(created.id);
  }
  await prisma.transaction.updateMany({ where: { householdId: w.h }, data: { cardStatementId: null } });
  // Every row has the same civil date and creation instant: only the id orders them.
  await prisma.transaction.updateMany({ where: { householdId: w.h }, data: { createdAt: new Date('2026-03-10T12:00:00.000Z') } });
  return ids;
}

async function walk(w: Awaited<ReturnType<typeof cardWorld>>, limit: number | undefined) {
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const result = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit, cursor });
    seen.push(...result.items.map((m) => m.id));
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return seen;
}

describe('unassigned card movements are paged, not truncated (DE-12)', () => {
  it('returns every movement beyond the old 200-row limit, each exactly once', async () => {
    const w = await cardWorld('CARD-PAGE-BIG');
    const ids = await postUnassigned(w, 205);
    expect(await walk(w, 50)).toEqual([...ids].sort());
  });

  it('defaults to a page of 50 with a next cursor when there are more', async () => {
    const w = await cardWorld('CARD-PAGE-DEFAULT');
    await postUnassigned(w, 60);
    const first = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null });
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { cursor: first.nextCursor! });
    expect(second.items).toHaveLength(10);
    expect(second.nextCursor).toBeNull();
  });

  it('caps the requested page size at 200', async () => {
    const w = await cardWorld('CARD-PAGE-CAP');
    await postUnassigned(w, 205);
    const page = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit: 1000 });
    expect(page.items).toHaveLength(200);
    expect(page.nextCursor).not.toBeNull();
  });

  it('keeps reading from the cursor when its own movement is assigned meanwhile', async () => {
    const w = await cardWorld('CARD-PAGE-ASSIGNED');
    const ids = await postUnassigned(w, 12);
    const first = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit: 5 });
    const cursor = first.nextCursor!;
    // Assigning the row that holds the cursor must not end the list.
    await cards.assignMovement(w.h, w.card, cursor, { role: 'OWNER', personId: null });
    const second = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit: 5, cursor });
    const sorted = [...ids].sort();
    expect(second.items.map((m) => m.id)).toEqual(sorted.slice(5, 10));
  });

  it('gives the same amounts and previews on every page size (totals do not depend on the page)', async () => {
    const w = await cardWorld('CARD-PAGE-PREVIEW');
    await postUnassigned(w, 7);
    const all = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit: 200 });
    expect(all.items).toHaveLength(7);
    const paged: typeof all.items = [];
    let cursor: string | undefined;
    do {
      const page = await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit: 3, cursor });
      paged.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(paged).toEqual(all.items);
  });
});

describe('the cursor of unassigned movements is checked before use', () => {
  it('an unknown cursor gives an empty page, not an error or a guess', async () => {
    const w = await cardWorld('CARD-CURSOR-UNKNOWN');
    await postUnassigned(w, 3);
    expect((await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null })).items).toHaveLength(3);
    expect(await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { cursor: newId() })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('a cursor of another household reveals nothing, even when it is a real movement', async () => {
    const mine = await cardWorld('CARD-CURSOR-MINE');
    await postUnassigned(mine, 4);
    expect((await cards.unassignedMovements(mine.h, mine.card, { role: 'OWNER', personId: null })).items).toHaveLength(4);
    const theirs = await cardWorld('CARD-CURSOR-OTHER');
    const [foreign] = await postUnassigned(theirs, 4);
    expect(await cards.unassignedMovements(mine.h, mine.card, { role: 'OWNER', personId: null }, { limit: 2, cursor: foreign })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('a cursor of another card in the same household reveals nothing', async () => {
    const w = await cardWorld('CARD-CURSOR-SIBLING');
    await postUnassigned(w, 3);
    expect((await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null })).items).toHaveLength(3);
    const otherCard = (await cards.create(w.h, { name: 'Outro', currency: 'EUR', closingDay: 5, dueDay: 15 })).id;
    const otherAccount = (await prisma.card.findUniqueOrThrow({ where: { id: otherCard } })).accountId;
    const sibling = await transactions.createExpense(w.h, {
      accountId: otherAccount,
      categoryId: w.expenseCategoryId,
      amount: '2.00',
      currency: 'EUR',
      // Sorts before this card's rows (2026-03-10): without the guard, the page would not be empty.
      date: day('2026-03-01'),
      description: 'Outro cartão',
    });
    expect(await cards.unassignedMovements(w.h, w.card, { role: 'OWNER', personId: null }, { limit: 2, cursor: sibling.id })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('another household cannot list this card at all', async () => {
    const w = await cardWorld('CARD-ISOLATION');
    await postUnassigned(w, 2);
    const other = await makeHousehold(prisma, 'CARD-ISOLATION-B');
    await expect(cards.unassignedMovements(other.householdId, w.card, { role: 'OWNER', personId: null })).rejects.toThrow();
  });
});
