/**
 * Dashboard filters by account and by category. Real PostgreSQL, synthetic data only.
 * Balances, cards and upcoming commitments are not narrowed: they are not tested here.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, transactions, refunds } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);
const OWNER = { role: 'OWNER', personId: null } as const;
const REFERENCE = new Date('2026-11-15T00:00:00.000Z');

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const account = (householdId: string, name: string) =>
  accounts.create(householdId, {
    name: `${name} ${newId().slice(-6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000',
    openingBalanceDate: day('2026-01-01'),
  });

/** Two household scenarios: A and B accounts, two expense categories, one refund of a credit on B. */
async function scenario(tag: string) {
  const H = await makeHousehold(prisma, tag);
  const a = await account(H.householdId, 'Conta A');
  const b = await account(H.householdId, 'Conta B');
  const other = await prisma.category.create({
    data: { id: newId(), householdId: H.householdId, name: `Outra ${tag}`, type: 'EXPENSE' },
  });
  const base = { date: day('2026-11-10') };
  const eA1 = await transactions.createExpense(H.householdId, {
    ...base,
    accountId: a.id,
    categoryId: H.expenseCategoryId,
    amount: '40.00',
    currency: 'EUR',
    description: 'A1',
  });
  await transactions.createExpense(H.householdId, {
    ...base,
    accountId: a.id,
    categoryId: other.id,
    amount: '25.00',
    currency: 'EUR',
    description: 'A2',
  });
  await transactions.createExpense(H.householdId, {
    ...base,
    accountId: b.id,
    categoryId: H.expenseCategoryId,
    amount: '60.00',
    currency: 'EUR',
    description: 'B1',
  });
  // A 10 EUR credit received on B, linked to the 40 EUR expense on A.
  const credit = await transactions.createIncome(H.householdId, {
    accountId: b.id,
    categoryId: H.incomeCategoryId,
    amount: '10.00',
    currency: 'EUR',
    date: day('2026-11-11'),
    description: 'Devolução',
  });
  await refunds.link(H.householdId, { creditTransactionId: credit.id, allocations: [{ expenseTransactionId: eA1.id, amount: '10.00' }] });
  return { H, a, b, other, categoryId: H.expenseCategoryId };
}

describe('dashboard filters by account and category', () => {
  it('without a filter: the whole household, with the linked refund taken off the expense', async () => {
    const { H } = await scenario('DSC-ALL');
    const { month, topCategories } = await dashboard.summary(H.householdId, OWNER, REFERENCE);

    expect(month.expense).toBe('115.000000');
    expect(month.refunds).toBe('10.000000');
    expect(month.income).toBe('0.000000');
    expect(sumAmounts(topCategories.map((c) => c.amount)).toFixed(6)).toBe('115.000000');
  });

  it('by account: only that account, and a credit on the other account is not taken off the income', async () => {
    const { H, a } = await scenario('DSC-ACC');
    const { month, topCategories } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: a.id });

    // A's expenses are 40 + 25; the 10 refund reduces A's expense. B's 60 is out, and so is its credit.
    expect(month.expense).toBe('55.000000');
    expect(month.refunds).toBe('10.000000');
    expect(month.income).toBe('0.000000');
    // Categories of A: the expense of 40, net of its 10 refund, and the 25 expense.
    expect(topCategories.map((c) => c.amount).sort()).toEqual(['25.000000', '30.000000']);
  });

  it('by account, with the credit on the same account: the refund also comes off the income', async () => {
    const H = await makeHousehold(prisma, 'DSC-SAME');
    const a = await account(H.householdId, 'Conta mesma');
    const eA = await transactions.createExpense(H.householdId, {
      date: day('2026-11-10'),
      accountId: a.id,
      categoryId: H.expenseCategoryId,
      amount: '40.00',
      currency: 'EUR',
      description: 'Despesa',
    });
    const credit = await transactions.createIncome(H.householdId, {
      accountId: a.id,
      categoryId: H.incomeCategoryId,
      amount: '10.00',
      currency: 'EUR',
      date: day('2026-11-11'),
      description: 'Devolução mesma conta',
    });
    await refunds.link(H.householdId, { creditTransactionId: credit.id, allocations: [{ expenseTransactionId: eA.id, amount: '10.00' }] });

    const { month } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: a.id });
    expect(month.expense).toBe('30.000000');
    expect(month.income).toBe('0.000000');
  });

  it('by category: only that category, with the refunds of its expenses', async () => {
    const { H, other } = await scenario('DSC-CAT');
    const { month, topCategories } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { categoryId: other.id });

    expect(month.expense).toBe('25.000000');
    expect(month.refunds).toBe('0.000000');
    expect(topCategories).toEqual([expect.objectContaining({ categoryId: other.id, amount: '25.000000' })]);
  });

  it('by category, the refund of the filtered category comes off it', async () => {
    const { H, categoryId } = await scenario('DSC-CAT-REF');
    const { month } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { categoryId });

    // The category's expenses are 40 + 60; the refund belongs to the 40 expense.
    expect(month.expense).toBe('90.000000');
    expect(month.refunds).toBe('10.000000');
  });

  it('the monthly trend follows the same filter', async () => {
    const { H, a } = await scenario('DSC-TREND');
    const { monthlyTrend } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: a.id });
    const november = monthlyTrend.find((m) => m.month === '2026-11')!;
    expect(november.byCurrency).toEqual([expect.objectContaining({ currency: 'EUR', expense: '55.000000', income: '0.000000' })]);
  });

  it('by account, a purchase paid from two accounts counts only the share of that account, as in the report', async () => {
    const H = await makeHousehold(prisma, 'DSC-MIXED');
    const bank = await account(H.householdId, 'Banco');
    const meal = await benefits.create(H.householdId, {
      name: `Cartão ${newId().slice(-6)}`,
      currency: 'EUR',
      openingBalance: '100',
      openingBalanceDate: day('2026-01-01'),
    });
    const purchase = await benefits.purchase(H.householdId, meal.id, {
      amount: '50',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Compra mista',
      otherPayment: { accountId: bank.id, amount: '20' },
    });
    const read = async (accountId?: string) => {
      const { month, topCategories, monthlyTrend } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId });
      const report = await reports.monthly(H.householdId, REFERENCE, OWNER, undefined, { accountId });
      expect(month.expense).toBe(report.expenses);
      expect(month.refunds).toBe(report.refunds);
      expect(topCategories.map((c) => c.amount)).toEqual([month.expense]);
      expect(monthlyTrend.at(-1)!.byCurrency[0]!.expense).toBe(month.expense);
      return month.expense;
    };

    expect([await read(), await read(bank.id), await read(meal.id)]).toEqual(['50.000000', '20.000000', '30.000000']);

    // A refund of 10 comes off each account in proportion to what it paid.
    const credit = await transactions.createIncome(H.householdId, {
      accountId: bank.id,
      categoryId: H.incomeCategoryId,
      amount: '10.00',
      currency: 'EUR',
      date: day('2026-11-11'),
      description: 'Devolução',
    });
    await refunds.link(H.householdId, {
      creditTransactionId: credit.id,
      allocations: [{ expenseTransactionId: purchase.id, amount: '10.00' }],
    });
    expect([await read(), await read(bank.id), await read(meal.id)]).toEqual(['40.000000', '16.000000', '24.000000']);
  });

  it('by account, a transfer fee counts only on the account that paid it', async () => {
    const H = await makeHousehold(prisma, 'DSC-FEE');
    const from = await account(H.householdId, 'Origem');
    const to = await account(H.householdId, 'Destino');
    await transactions.createTransfer(H.householdId, {
      fromAccountId: from.id,
      toAccountId: to.id,
      amount: '100.00',
      currency: 'EUR',
      feeAmount: '2.00',
      feeCategoryId: H.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Transferência com tarifa',
    });
    const expense = async (accountId?: string) => (await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId })).month.expense;
    expect([await expense(), await expense(from.id), await expense(to.id)]).toEqual(['2.000000', '2.000000', '0.000000']);
  });

  it('an account of another household narrows to nothing and reveals nothing', async () => {
    const mine = await makeHousehold(prisma, 'DSC-ISO-MINE');
    const theirs = await scenario('DSC-ISO-THEIRS');
    const { month, topCategories } = await dashboard.summary(mine.householdId, OWNER, REFERENCE, { accountId: theirs.a.id });
    expect(month.expense).toBe('0.000000');
    expect(topCategories).toEqual([]);
  });
});
