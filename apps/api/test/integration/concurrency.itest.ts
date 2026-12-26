import { Prisma } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, connect, makeHousehold, sumAmounts, unbalancedMovements } from './helpers';

const { prisma, accounts, cards, transactions } = connect();

let H: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'CONC');
});
// Whatever the race, the books close: every movement to zero in each currency.
afterEach(async () => {
  expect(await unbalancedMovements(prisma, H.householdId)).toEqual([]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const YEAR = 2100 + Math.floor(Math.random() * 7000);
let seq = 0;
const nextDate = () => new Date(Date.UTC(YEAR + seq++, 5, 10));

async function cardWithStatement(amount: string) {
  const bank = await accounts.create(H.householdId, {
    name: 'Banco',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '10000.00',
  });
  const card = await cards.create(H.householdId, {
    name: 'Cartão',
    currency: 'EUR',
    closingDay: 25,
    dueDay: 5,
    creditLimit: '5000.00',
  } as never);
  const purchase = await transactions.createExpense(H.householdId, {
    cardId: card.id,
    categoryId: H.expenseCategoryId,
    amount,
    currency: 'EUR',
    date: nextDate(),
    description: 'Compra',
  });
  return { bank, card, statementId: purchase.cardStatementId! };
}

describe('card statement payments under concurrency', () => {
  it('never lets two simultaneous payments overpay a statement', async () => {
    const { bank, card, statementId } = await cardWithStatement('100.00');
    const pay = (amount: string) =>
      transactions.payCardStatement(H.householdId, {
        cardId: card.id,
        fromAccountId: bank.id,
        amount,
        date: nextDate(),
        statementId,
      });

    // Cada pagamento sozinho cabe na dívida (80 <= 100); juntos excedem-na (160).
    const results = await Promise.allSettled([pay('80.00'), pay('80.00')]);

    const paid = await prisma.posting.aggregate({
      where: {
        transaction: { cardStatementId: statementId, kind: 'CARD_PAYMENT', status: { not: 'CANCELLED' } },
        accountId: card.accountId,
      },
      _sum: { amount: true },
    });
    expect(paid._sum.amount?.toFixed(2)).toBe('80.00');
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const statement = await prisma.cardStatement.findUniqueOrThrow({ where: { id: statementId } });
    expect(statement.paidAmount.toFixed(2)).toBe('80.00');
    expect(await balanceOf(prisma, H.householdId, bank.id)).toBe('9920.000000');
  });

  // Only purchases run concurrently here; cancellation under concurrency is not covered by this test.
  it('keeps the statement total consistent with its postings after concurrent purchases', async () => {
    const { card } = await cardWithStatement('50.00');
    const date = nextDate();
    const buy = () =>
      transactions.createExpense(H.householdId, {
        cardId: card.id,
        categoryId: H.expenseCategoryId,
        amount: '10.00',
        currency: 'EUR',
        date,
        description: 'Compra concorrente',
      });
    await Promise.all(Array.from({ length: 8 }, buy));

    const real = await prisma.posting.aggregate({
      where: { accountId: card.accountId, transaction: { cardStatementId: { not: null }, status: { not: 'CANCELLED' }, kind: 'EXPENSE' } },
      _sum: { amount: true },
    });
    const statements = await prisma.cardStatement.findMany({ where: { cardId: card.id } });
    const sum = sumAmounts(statements.map((s) => s.totalAmount));
    expect(sum.toFixed(2)).toBe('130.00');
    expect(real._sum.amount?.negated().toFixed(2)).toBe('130.00');
  });
});

describe('cancelling a transaction twice', () => {
  it('cancels once; the second attempt (even simultaneous) is refused and leaves one revision and one audit event', async () => {
    const bank = await accounts.create(H.householdId, {
      name: 'Conta',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '500.00',
    });
    const tx = await transactions.createExpense(H.householdId, {
      accountId: bank.id,
      categoryId: H.expenseCategoryId,
      amount: '20.00',
      currency: 'EUR',
      date: nextDate(),
      description: 'Para cancelar',
    });

    const results = await Promise.allSettled([
      transactions.cancel(H.householdId, tx.id, 'engano'),
      transactions.cancel(H.householdId, tx.id, 'engano'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    await expect(transactions.cancel(H.householdId, tx.id, 'outra vez')).rejects.toThrow();
    expect(await prisma.transactionRevision.count({ where: { transactionId: tx.id } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { entityId: tx.id, action: 'transaction.cancelled' } })).toBe(1);
  });
});

describe('mixed load on a single statement (deadlock stress)', () => {
  it('purchases, payments and cancellations in parallel never deadlock and leave the statement equal to its postings', async () => {
    for (let round = 0; round < 5; round++) {
      const { bank, card, statementId } = await cardWithStatement('200.00');
      const date = nextDate();
      const buy = () =>
        transactions.createExpense(H.householdId, {
          cardId: card.id,
          categoryId: H.expenseCategoryId,
          amount: '10.00',
          currency: 'EUR',
          date,
          description: 'Carga',
        });
      const first = await transactions.createExpense(H.householdId, {
        cardId: card.id,
        categoryId: H.expenseCategoryId,
        amount: '7.00',
        currency: 'EUR',
        date: nextDate(),
        description: 'Para cancelar',
      });

      const ops: Array<Promise<unknown>> = [];
      for (let i = 0; i < 10; i++) ops.push(buy());
      for (let i = 0; i < 3; i++) {
        ops.push(
          transactions.payCardStatement(H.householdId, {
            cardId: card.id,
            fromAccountId: bank.id,
            amount: '30.00',
            date: nextDate(),
            statementId,
          }),
        );
      }
      ops.push(transactions.cancel(H.householdId, first.id, 'carga'));
      const results = await Promise.allSettled(ops);

      // Falhas de negócio (4xx) são aceitáveis; deadlock ou erro interno não.
      for (const r of results) {
        if (r.status === 'rejected') {
          const reason = r.reason as { status?: number; message?: string };
          expect(reason.message ?? '').not.toMatch(/deadlock|40P01|unique constraint/i);
          expect(reason.status).toBeLessThan(500);
        }
      }

      // O valor materializado de cada fatura do cartão é igual ao que as postings dizem.
      for (const s of await prisma.cardStatement.findMany({ where: { cardId: card.id } })) {
        const purchases = await prisma.posting.aggregate({
          where: {
            accountId: card.accountId,
            transaction: { cardStatementId: s.id, status: { not: 'CANCELLED' }, kind: { not: 'CARD_PAYMENT' } },
          },
          _sum: { amount: true },
        });
        const payments = await prisma.posting.aggregate({
          where: { accountId: card.accountId, transaction: { cardStatementId: s.id, status: { not: 'CANCELLED' }, kind: 'CARD_PAYMENT' } },
          _sum: { amount: true },
        });
        const zero = new Prisma.Decimal(0);
        expect(s.totalAmount.toFixed(2)).toBe(zero.minus(purchases._sum.amount ?? zero).toFixed(2));
        expect(s.paidAmount.toFixed(2)).toBe((payments._sum.amount ?? zero).toFixed(2));
        expect(s.paidAmount.lessThanOrEqualTo(s.totalAmount)).toBe(true);
      }
    }
  });
  it('a bank expense paid by a card statement while it is cancelled is cancelled once (senior review, 01 FIN-23)', async () => {
    const bank = await accounts.create(H.householdId, {
      name: 'Banco concorrencia',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '10000.00',
    });
    const card = await cards.create(H.householdId, {
      name: 'Cartao concorrencia',
      currency: 'EUR',
      closingDay: 25,
      dueDay: 5,
      creditLimit: '5000.00',
    } as never);
    const purchase = await transactions.createExpense(H.householdId, {
      cardId: card.id,
      categoryId: H.expenseCategoryId,
      amount: '60.00',
      currency: 'EUR',
      date: nextDate(),
      description: 'Compra para concorrencia',
    });
    const debit = await transactions.createExpense(H.householdId, {
      accountId: bank.id,
      categoryId: H.expenseCategoryId,
      amount: '60.00',
      currency: 'EUR',
      date: nextDate(),
      description: 'Debito bancario',
    });

    const pay = transactions.payCardStatement(H.householdId, {
      cardId: card.id,
      fromAccountId: bank.id,
      amount: '60.00',
      date: nextDate(),
      statementId: purchase.cardStatementId!,
      linkToTransactionId: debit.id,
    } as never);
    const cancel = transactions.cancel(H.householdId, debit.id, 'Cancelamento concorrente');
    const [paid] = await Promise.allSettled([pay, cancel]);

    // One payment at most, and the money left the bank once or not at all.
    const payments = await prisma.transaction.count({
      where: { kind: 'CARD_PAYMENT', cardStatementId: purchase.cardStatementId, status: { not: 'CANCELLED' } },
    });
    expect(payments).toBe(paid.status === 'fulfilled' ? 1 : 0);
    expect(await balanceOf(prisma, H.householdId, bank.id)).toBe(paid.status === 'fulfilled' ? '9940.000000' : '10000.000000');

    const cancelled = await prisma.auditEvent.count({
      where: { householdId: H.householdId, action: 'transaction.cancelled', entityId: debit.id },
    });
    expect(cancelled).toBe(1);
  });
  it('a card refund racing the cancellation of its purchase never deadlocks (senior review, 01 FIN-07)', async () => {
    const { card, statementId } = await cardWithStatement('100.00');
    const purchase = await prisma.transaction.findFirstOrThrow({
      where: { householdId: H.householdId, cardStatementId: statementId, kind: 'EXPENSE' },
      select: { id: true },
    });

    const refund = transactions.recordCardRefund(H.householdId, {
      cardId: card.id,
      categoryId: H.incomeCategoryId,
      amount: '40.00',
      date: nextDate(),
      description: 'Reembolso concorrente',
      purchaseTransactionId: purchase.id,
      idempotencyKey: `refund-${purchase.id}`,
    });
    const cancel = transactions.cancel(H.householdId, purchase.id, 'Cancelamento concorrente');
    const results = await Promise.allSettled([refund, cancel]);

    for (const r of results) {
      if (r.status === 'rejected') {
        expect(String(r.reason?.message ?? r.reason)).not.toMatch(/deadlock|40P01|P2028/i);
      }
    }
    // The cancellation always goes through, and a cancelled purchase keeps no live link.
    expect(results[1]!.status).toBe('fulfilled');
    expect(await prisma.refundLink.count({ where: { expenseTransactionId: purchase.id, unlinkedAt: null } })).toBe(0);
    const statement = await prisma.cardStatement.findUniqueOrThrow({ where: { id: statementId } });
    const kept = await prisma.posting.findMany({
      where: { accountId: card.accountId, transaction: { cardStatementId: statementId, status: { not: 'CANCELLED' } } },
      select: { amount: true },
    });
    expect(statement.totalAmount.toFixed(2)).toBe(
      sumAmounts(kept.map((p) => p.amount))
        .negated()
        .toFixed(2),
    );
  });
});
