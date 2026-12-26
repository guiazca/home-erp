import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, connect, makeHousehold } from './helpers';
import { Prisma } from '@prisma/client';

const { prisma, accounts, cards, transactions } = connect();
let H: Awaited<ReturnType<typeof makeHousehold>>;
let O: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'AUD2');
  O = await makeHousehold(prisma, 'AUD2-OTHER');
});
afterAll(async () => {
  await prisma.$disconnect();
});
const YEAR = 2100 + Math.floor(Math.random() * 7000);
let seq = 0;
const nextDate = () => new Date(Date.UTC(YEAR + seq++, 5, 10));
const acct = (h = H, currency = 'EUR') =>
  accounts.create(h.householdId, { name: 'C', kind: 'ASSET', type: 'CHECKING', currency, openingBalance: '1000.00' });
const bal = (id: string, h = H) => balanceOf(prisma, h.householdId, id);

describe('transfers', () => {
  it('a fee without a fee category is refused instead of silently dropped', async () => {
    const a = await acct();
    const b = await acct();
    const r = await transactions
      .createTransfer(H.householdId, {
        fromAccountId: a.id,
        toAccountId: b.id,
        amount: '100.00',
        currency: 'EUR',
        feeAmount: '2.00',
        date: nextDate(),
        description: 't',
      })
      .catch((e: unknown) => e);
    const moved = new Prisma.Decimal(await bal(a.id));
    // Ou recusa, ou debita a taxa: nunca aceita e ignora.
    expect(r instanceof Error || moved.equals(898)).toBe(true);
  });

  it('a fee category must be an expense category', async () => {
    const a = await acct();
    const b = await acct();
    const r = await transactions
      .createTransfer(H.householdId, {
        fromAccountId: a.id,
        toAccountId: b.id,
        amount: '100.00',
        currency: 'EUR',
        feeAmount: '2.00',
        feeCategoryId: H.incomeCategoryId,
        date: nextDate(),
        description: 't',
      })
      .catch((e: unknown) => e);
    expect(r instanceof Error).toBe(true);
  });

  it('refuses accounts and categories from another household', async () => {
    const a = await acct();
    const foreign = await acct(O);
    await expect(
      transactions.createTransfer(H.householdId, {
        fromAccountId: a.id,
        toAccountId: foreign.id,
        amount: '1.00',
        currency: 'EUR',
        date: nextDate(),
        description: 't',
      }),
    ).rejects.toThrow();
  });
});

describe('cancellation side effects', () => {
  async function cardWithPurchase() {
    const bank = await acct();
    const card = await cards.create(H.householdId, {
      name: 'Cartão',
      currency: 'EUR',
      closingDay: 25,
      dueDay: 5,
      creditLimit: '5000.00',
    } as never);
    const p = await transactions.createExpense(H.householdId, {
      cardId: card.id,
      categoryId: H.expenseCategoryId,
      amount: '100.00',
      currency: 'EUR',
      date: nextDate(),
      description: 'Compra',
    });
    return { bank, card, statementId: p.cardStatementId! };
  }

  it('cancelling a card payment reopens the statement debt', async () => {
    const { bank, card, statementId } = await cardWithPurchase();
    const pay = await transactions.payCardStatement(H.householdId, {
      cardId: card.id,
      fromAccountId: bank.id,
      amount: '100.00',
      date: nextDate(),
      statementId,
    });
    expect((await prisma.cardStatement.findUniqueOrThrow({ where: { id: statementId } })).status).toBe('PAID');
    await transactions.cancel(H.householdId, pay.id, 'engano');
    const s = await prisma.cardStatement.findUniqueOrThrow({ where: { id: statementId } });
    expect(s.paidAmount.toFixed(2)).toBe('0.00');
    expect(s.status).not.toBe('PAID');
  });

  it('cancelling an installment expense marks that installment as cancelled and lowers the statement', async () => {
    const card = await cards.create(H.householdId, {
      name: 'Cartão P',
      currency: 'EUR',
      closingDay: 25,
      dueDay: 5,
      creditLimit: '5000.00',
    } as never);
    const plan = await transactions.createInstallmentPurchase(H.householdId, {
      cardId: card.id,
      categoryId: H.expenseCategoryId,
      totalAmount: '300.00',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: nextDate(),
      description: 'Parcelado',
    });
    const inst = await prisma.installment.findFirstOrThrow({ where: { planId: plan.planId, sequence: 1 } });
    const tx = await prisma.transaction.findFirstOrThrow({ where: { installmentId: inst.id } });
    await transactions.cancel(H.householdId, tx.id, 'devolução');
    const after = await prisma.installment.findUniqueOrThrow({ where: { id: inst.id } });
    expect(after.status).toBe('CANCELLED');
    const st = await prisma.cardStatement.findUniqueOrThrow({ where: { id: inst.cardStatementId! } });
    expect(st.totalAmount.toFixed(2)).toBe('0.00');
  });

  it('cannot cancel a transaction of another household', async () => {
    const a = await acct();
    const t = await transactions.createExpense(H.householdId, {
      accountId: a.id,
      categoryId: H.expenseCategoryId,
      amount: '5.00',
      currency: 'EUR',
      date: nextDate(),
      description: 'x',
    });
    await expect(transactions.cancel(O.householdId, t.id, 'x')).rejects.toThrow();
    expect(new Prisma.Decimal(await bal(a.id)).toFixed(2)).toBe('995.00');
  });
});
