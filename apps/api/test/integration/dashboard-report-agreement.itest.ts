import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { householdToday } from '../../src/shared/household-today';
import { addDays, addMonths, endOfMonth, startOfMonth } from '../../src/shared/dates';
import { newId } from '../../src/shared/id';

/** Financial audit FIN-010 and FIN-011: dashboard and monthly report give the same answers. */
const { prisma, accounts, transactions } = connect();
const rates = new ExchangeRatesService(prisma);
const reports = new ReportsService(prisma, rates);
const dashboard = new DashboardService(prisma, accounts, new CalendarService(prisma), reports);
const owner = { role: 'OWNER', personId: null } as const;
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const account = (householdId: string, currency: string, openingBalance = '1000') =>
  accounts.create(householdId, {
    name: `Conta ${currency} ${newId().slice(-6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency,
    openingBalance,
    openingBalanceDate: day('2026-01-01'),
  });

describe('dashboard and monthly report (FIN-010)', () => {
  it('give the same income and expense, converted, transfer fee included', async () => {
    const H = await makeHousehold(prisma, 'AGREE');
    const eur = await account(H.householdId, 'EUR');
    const other = await account(H.householdId, 'EUR');
    const brl = await account(H.householdId, 'BRL');
    await rates.create(H.householdId, {
      fromCurrency: 'BRL',
      toCurrency: 'EUR',
      rate: '0.2',
      referenceDate: day('2026-03-01'),
      source: 'synthetic',
    });
    const base = { date: day('2026-03-10'), categoryId: H.expenseCategoryId };
    await transactions.createExpense(H.householdId, { ...base, accountId: eur.id, amount: '40.00', currency: 'EUR', description: 'a' });
    await transactions.createExpense(H.householdId, { ...base, accountId: brl.id, amount: '300.00', currency: 'BRL', description: 'b' });
    await transactions.createTransfer(H.householdId, {
      fromAccountId: eur.id,
      toAccountId: other.id,
      amount: '10.00',
      currency: 'EUR',
      feeAmount: '1.50',
      feeCategoryId: H.expenseCategoryId,
      date: day('2026-03-11'),
      description: 'fee',
    });

    const report = await reports.monthly(H.householdId, day('2026-03-15'), owner);
    const { month, monthlyTrend, topCategories } = await dashboard.summary(H.householdId, owner, day('2026-03-15'));

    expect(report.expenses).toBe('101.500000');
    expect(month.expense).toBe(report.expenses);
    expect(month.income).toBe(report.income);
    expect(month.net).toBe(report.net);
    expect(monthlyTrend.at(-1)?.total).toEqual({ currency: 'EUR', income: report.income, expense: report.expenses });
    expect(topCategories.find((c) => c.currency === 'EUR')?.amount).toBe('41.500000');
  });
});

describe('balances of the current month (FIN-011)', () => {
  it('are cut at today everywhere, and a closed account counts while it existed', async () => {
    const H = await makeHousehold(prisma, 'CUT');
    const today = await householdToday(prisma, H.householdId);
    const open = await account(H.householdId, 'EUR', '100');
    const closed = await account(H.householdId, 'EUR', '50');
    const lastMonth = addDays(startOfMonth(today), -1);
    const spend = (accountId: string, amount: string, date: Date) =>
      transactions.createExpense(H.householdId, {
        accountId,
        categoryId: H.expenseCategoryId,
        amount,
        currency: 'EUR',
        date,
        description: 'x',
      });
    // Emptied last month, then closed.
    await spend(closed.id, '50.00', lastMonth);
    await prisma.financialAccount.update({ where: { id: closed.id }, data: { status: 'CLOSED' } });
    // Dated after today: not part of any balance of this month yet.
    await spend(open.id, '30.00', addDays(today, 1));
    const twoMonthsAgo = startOfMonth(addMonths(today, -2));

    const listed = (await accounts.listWithBalances(H.householdId, owner)).find((a) => a.id === open.id)!;
    const balances = await reports.balances(H.householdId, today, owner);
    const { balanceTrend } = await dashboard.summary(H.householdId, owner);

    expect(listed.currentBalance).toBe('100.000000');
    expect(balances.accounts.map((a) => [a.accountId, a.balance])).toEqual([[open.id, '100.000000']]);
    const trendAt = (d: Date) => balanceTrend.find((m) => m.month === d.toISOString().slice(0, 7))?.byCurrency[0]?.balance;
    expect(trendAt(today)).toBe('100.000000');
    // Both accounts existed then: 100 + 50.
    expect(trendAt(twoMonthsAgo)).toBe('150.000000');
    const before = await reports.balances(H.householdId, endOfMonth(twoMonthsAgo), owner);
    expect(before.accounts.map((a) => a.balance).sort()).toEqual(['100.000000', '50.000000']);
    // A past month is cut at its end.
    const past = await reports.balances(H.householdId, lastMonth, owner);
    expect(past.accounts.map((a) => a.balance).sort()).toEqual(['0.000000', '100.000000']);
  });
});
