/**
 * The permanent money invariants of the test plan (financial audit, FIN-028), each
 * checked with a query of its own against PostgreSQL. Synthetic data only.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, connect, makeHousehold, sumAmounts, unbalancedMovements } from './helpers';

const { prisma, accounts, cards, transactions } = connect();
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const OWNER = { role: 'OWNER', personId: null } as const;

beforeAll(async () => {
  await prisma.$connect();
});
afterEach(async () => {
  expect(await unbalancedMovements(prisma)).toEqual([]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function world(label: string, currency = 'EUR') {
  const H = await makeHousehold(prisma, label);
  const account = async (name: string) =>
    (
      await accounts.create(H.householdId, {
        name,
        kind: 'ASSET',
        type: 'CHECKING',
        currency,
        openingBalance: '10000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
  const card = await cards.create(H.householdId, { name: `Cartão ${label}`, currency, closingDay: 20, dueDay: 28 });
  return { ...H, bank: await account('Banco'), savings: await account('Poupança'), card };
}

/** Balance shown by the accounts list, against opening balance plus every counted line. */
async function assertBalances(householdId: string) {
  const listed = await accounts.listWithBalances(householdId, OWNER);
  for (const account of listed) {
    expect([account.id, account.balance]).toEqual([account.id, await balanceOf(prisma, householdId, account.id)]);
  }
}

describe('installments add up to what was financed, in currencies of 0, 2 and 3 decimals', () => {
  it.each([
    ['JPY', '100001'],
    ['EUR', '1000.01'],
    ['KWD', '1000.001'],
  ])(
    '%s',
    async (currency, total) => {
      const W = await world(`INST-${currency}`, currency);
      for (const installmentCount of [1, 2, 3, 7, 120]) {
        const plan = await transactions.createInstallmentPurchase(W.householdId, {
          cardId: W.card.id,
          categoryId: W.expenseCategoryId,
          totalAmount: total,
          installmentCount,
          currency,
          purchaseDate: day('2026-11-04'),
          description: `${installmentCount}x`,
        });
        const parts = await prisma.installment.findMany({ where: { planId: plan.planId }, select: { amount: true } });
        expect(parts).toHaveLength(installmentCount);
        expect(sumAmounts(parts.map((p) => p.amount)).equals(total)).toBe(true);
      }
    },
    120_000,
  );
});

describe('the same form sent three times at once records one movement', () => {
  async function thrice<T>(send: () => Promise<T>): Promise<T[]> {
    return Promise.all([send(), send(), send()]);
  }
  const movements = (householdId: string, kind: 'TRANSFER' | 'CARD_PAYMENT' | 'INCOME') =>
    prisma.transaction.count({ where: { householdId, kind } });

  it('a transfer', async () => {
    const W = await world('IDEM-TRANSFER');
    const results = await thrice(() =>
      transactions.createTransfer(W.householdId, {
        fromAccountId: W.bank,
        toAccountId: W.savings,
        amount: '25.00',
        currency: 'EUR',
        date: day('2026-11-04'),
        description: 'Transferência sintética',
        idempotencyKey: 'one-transfer',
      }),
    );
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await movements(W.householdId, 'TRANSFER')).toBe(1);
    await assertBalances(W.householdId);
  });

  it('a card statement payment and a card refund', async () => {
    const W = await world('IDEM-CARD');
    const purchase = await transactions.createExpense(W.householdId, {
      cardId: W.card.id,
      categoryId: W.expenseCategoryId,
      amount: '80.00',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'Compra sintética',
    });

    const paid = await thrice(() =>
      transactions.payCardStatement(W.householdId, {
        cardId: W.card.id,
        fromAccountId: W.bank,
        amount: '30.00',
        date: day('2026-11-25'),
        statementId: purchase.cardStatementId!,
        idempotencyKey: 'one-payment',
      }),
    );
    expect(new Set(paid.map((r) => r.id)).size).toBe(1);
    expect(await movements(W.householdId, 'CARD_PAYMENT')).toBe(1);

    const refunded = await thrice(() =>
      transactions.recordCardRefund(W.householdId, {
        cardId: W.card.id,
        categoryId: W.incomeCategoryId,
        amount: '10.00',
        date: day('2026-11-26'),
        description: 'Reembolso sintético',
        purchaseTransactionId: purchase.id,
        idempotencyKey: 'one-refund',
      }),
    );
    expect(new Set(refunded.map((r) => r.id)).size).toBe(1);
    expect(await movements(W.householdId, 'INCOME')).toBe(1);
    expect(await prisma.refundLink.count({ where: { householdId: W.householdId } })).toBe(1);
    await assertBalances(W.householdId);
  });
});

describe('cancelling and correcting never delete a line nor change its value', () => {
  const lines = (householdId: string) =>
    prisma.posting
      .findMany({
        where: { transaction: { householdId } },
        select: { id: true, accountId: true, categoryId: true, currency: true, amount: true },
        orderBy: { id: 'asc' },
      })
      .then((rows) => rows.map((r) => ({ ...r, amount: r.amount.toFixed(6) })));

  it('keeps every booked line, and the balances follow', async () => {
    const W = await world('HISTORY');
    const spend = (amount: string, description: string) => ({
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-04'),
      description,
    });
    const first = await transactions.createExpense(W.householdId, spend('10.00', 'Para corrigir'));
    const second = await transactions.createExpense(W.householdId, spend('20.00', 'Para cancelar'));
    const before = await lines(W.householdId);

    await transactions.correct(W.householdId, first.id, { ...spend('12.00', 'Corrigida'), reason: 'engano' });
    await transactions.cancel(W.householdId, second.id, 'engano');

    const after = await lines(W.householdId);
    expect(after.filter((line) => before.some((b) => b.id === line.id))).toEqual(before);
    expect(after).toHaveLength(before.length + 2);
    expect(await balanceOf(prisma, W.householdId, W.bank)).toBe('9988.000000');
    await assertBalances(W.householdId);
  });
});

describe('archiving an account while a movement is being written', () => {
  it('records the movement or refuses it, and the balance matches either way', async () => {
    const W = await world('ARCHIVE-RACE');
    for (let round = 0; round < 5; round++) {
      const [spent, archived] = await Promise.allSettled([
        transactions.createExpense(W.householdId, {
          accountId: W.savings,
          categoryId: W.expenseCategoryId,
          amount: '1.00',
          currency: 'EUR',
          date: day('2026-11-04'),
          description: `Corrida ${round}`,
        }),
        accounts.archive(W.householdId, W.savings),
      ]);
      expect(archived.status).toBe('fulfilled');
      if (spent.status === 'rejected') expect((spent.reason as { status?: number }).status).toBe(400);
      expect(await prisma.transaction.count({ where: { householdId: W.householdId, description: `Corrida ${round}` } })).toBe(
        spent.status === 'fulfilled' ? 1 : 0,
      );
      await assertBalances(W.householdId);
      await accounts.reactivate(W.householdId, W.savings);
    }
  });
});
