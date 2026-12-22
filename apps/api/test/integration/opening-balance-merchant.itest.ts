/** CON-014 and CON-005: what is checked is checked in the transaction that writes (R2.2). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf, refusalText } from './refusal-text';
import { connect, makeHousehold } from './helpers';

const { prisma, accounts, cards, transactions, ledger } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const DATE = new Date('2026-11-20T00:00:00.000Z');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const accountId = (await accounts.create(h, { name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100' }))
    .id;
  return { ...H, h, accountId };
}

const openingBalance = async (id: string) => (await prisma.financialAccount.findUniqueOrThrow({ where: { id } })).openingBalance.toString();

/** Resolves once some backend of this database waits for a lock, or gives up. */
async function someoneWaitsForALock(settled: () => boolean) {
  for (let i = 0; i < 100 && !settled(); i++) {
    const [row] = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (row!.n > 0n) return;
    await sleep(20);
  }
}

describe('the opening balance against a first movement (CON-014)', () => {
  it('is refused while the first movement is being written', async () => {
    const w = await world('CON014');
    let written!: () => void;
    let release!: () => void;
    const isWritten = new Promise<void>((r) => (written = r));
    const held = new Promise<void>((r) => (release = r));

    const movement = prisma.$transaction(
      async (tx) => {
        await ledger.createTransaction(
          {
            householdId: w.h,
            kind: 'EXPENSE',
            description: 'first',
            date: DATE,
            postings: [
              { accountId: w.accountId, amount: '-1', currency: 'EUR' },
              { categoryId: w.expenseCategoryId, amount: '1', currency: 'EUR' },
            ],
          },
          tx,
        );
        written();
        await held;
      },
      { timeout: 20_000 },
    );
    await isWritten;

    let settled = false;
    const change = accounts
      .update(w.h, w.accountId, { openingBalance: '999' })
      .then(
        () => 'accepted',
        (e: unknown) => refusalText(e),
      )
      .finally(() => (settled = true));
    await someoneWaitsForALock(() => settled);
    release();
    await movement;

    expect(await change).toMatch(/enquanto a conta não tem movimentos/);
    expect(await openingBalance(w.accountId)).toBe('100');
  });

  it('still changes while there are no movements, and a later movement is accepted', async () => {
    const w = await world('CON014-OK');
    await accounts.update(w.h, w.accountId, { openingBalance: '999' });
    expect(await openingBalance(w.accountId)).toBe('999');
    await transactions.createExpense(w.h, {
      accountId: w.accountId,
      categoryId: w.expenseCategoryId,
      amount: '1',
      currency: 'EUR',
      date: DATE,
      description: 'after',
    });
  });

  it('another household cannot change it', async () => {
    const w = await world('CON014-A');
    const other = await world('CON014-B');
    await expect(await refusalOf(accounts.update(other.h, w.accountId, { openingBalance: '999' }))).toMatch(/não encontrada/);
    expect(await openingBalance(w.accountId)).toBe('100');
  });
});

describe('two different expenses naming the same new merchant (CON-005)', () => {
  it('both are recorded, with one merchant', async () => {
    const w = await world('CON005');
    const ROUNDS = 10;
    for (let round = 0; round < ROUNDS; round++) {
      const results = await Promise.allSettled(
        ['12.50', '7.30'].map((amount) =>
          transactions.createExpense(w.h, {
            accountId: w.accountId,
            categoryId: w.expenseCategoryId,
            amount,
            currency: 'EUR',
            date: DATE,
            description: `round ${round} ${amount}`,
            merchantName: `Mercado Novo ${round}`,
          }),
        ),
      );
      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    }
    expect(await prisma.merchant.count({ where: { householdId: w.h } })).toBe(ROUNDS);
    expect(await prisma.transaction.count({ where: { householdId: w.h, merchantId: { not: null } } })).toBe(2 * ROUNDS);
  });

  it('a card purchase and an installment purchase naming the same new merchant do not deadlock', async () => {
    const w = await world('CON005-CARD');
    const card = await cards.create(w.h, { name: 'Cartão', currency: 'EUR', closingDay: 25, dueDay: 5, creditLimit: '5000' } as never);
    const ROUNDS = 10;
    for (let round = 0; round < ROUNDS; round++) {
      const common = { cardId: card.id, categoryId: w.expenseCategoryId, currency: 'EUR', merchantName: `Loja Parcelada ${round}` };
      const single = () => transactions.createExpense(w.h, { ...common, amount: '10', date: DATE, description: 'single' });
      const split = () =>
        transactions.createInstallmentPurchase(w.h, {
          ...common,
          totalAmount: '30',
          installmentCount: 3,
          purchaseDate: DATE,
          description: 'split',
        });
      // Alternates which one starts first.
      const results = await Promise.allSettled(round % 2 ? [single(), split()] : [split(), single()]);
      expect(results.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
    }
  });

  it('reuses the merchant by normalized name and never one of another household', async () => {
    const w = await world('CON005-A');
    const other = await world('CON005-B');
    const spend = (x: typeof w, merchantName: string) =>
      transactions.createExpense(x.h, {
        accountId: x.accountId,
        categoryId: x.expenseCategoryId,
        amount: '1',
        currency: 'EUR',
        date: DATE,
        description: 'd',
        merchantName,
      });
    const [a, b, c] = [await spend(w, 'Loja  Central'), await spend(w, ' loja central '), await spend(other, 'Loja Central')];
    const merchantOf = async (id: string) =>
      (await prisma.transaction.findUniqueOrThrow({ where: { id }, include: { merchant: true } })).merchant!;
    expect((await merchantOf(a.id)).id).toBe((await merchantOf(b.id)).id);
    expect((await merchantOf(c.id)).householdId).toBe(other.h);
    expect((await merchantOf(c.id)).id).not.toBe((await merchantOf(a.id)).id);
  });
});
