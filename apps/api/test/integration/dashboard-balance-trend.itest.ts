/**
 * Balance evolution on the dashboard: the balance of the asset accounts at the end of
 * each of the last six months, per currency. Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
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
const account = (householdId: string, currency: string, openingBalance: string, openingBalanceDate: string) =>
  accounts.create(householdId, {
    name: `Conta ${currency} ${newId().slice(-6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency,
    openingBalance,
    openingBalanceDate: day(openingBalanceDate),
  });

const balanceOf = (trend: { month: string; byCurrency: { currency: string; balance: string }[] }[], month: string) =>
  trend.find((m) => m.month === month)!.byCurrency;

describe('dashboard balance evolution', () => {
  it('shows the month-end balance of each account, per currency, and only from the opening date', async () => {
    const H = await makeHousehold(prisma, 'BAL-EVO');
    const eur = await account(H.householdId, 'EUR', '1000', '2026-01-01');
    await transactions.createExpense(H.householdId, {
      date: day('2026-10-10'),
      accountId: eur.id,
      categoryId: H.expenseCategoryId,
      amount: '40.00',
      currency: 'EUR',
      description: 'Outubro',
    });
    await transactions.createIncome(H.householdId, {
      accountId: eur.id,
      categoryId: H.incomeCategoryId,
      amount: '100.00',
      currency: 'EUR',
      date: day('2026-11-05'),
      description: 'Novembro',
    });
    await account(H.householdId, 'BRL', '5000', '2026-11-20');

    const { balanceTrend } = await dashboard.summary(H.householdId, OWNER, REFERENCE);

    expect(balanceTrend.map((m) => m.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(balanceOf(balanceTrend, '2026-09')).toEqual([{ currency: 'EUR', balance: '1000.000000' }]);
    expect(balanceOf(balanceTrend, '2026-10')).toEqual([{ currency: 'EUR', balance: '960.000000' }]);
    // The BRL account opens on 20 November: it is not counted in October, and it is by the end of November.
    expect(balanceOf(balanceTrend, '2026-11')).toEqual([
      { currency: 'BRL', balance: '5000.000000' },
      { currency: 'EUR', balance: '1060.000000' },
    ]);
  });

  it('never mixes currencies: each currency keeps its own total', async () => {
    const H = await makeHousehold(prisma, 'BAL-CUR');
    await account(H.householdId, 'EUR', '200', '2026-01-01');
    await account(H.householdId, 'BRL', '300', '2026-01-01');
    const { balanceTrend } = await dashboard.summary(H.householdId, OWNER, REFERENCE);
    expect(balanceOf(balanceTrend, '2026-11')).toEqual([
      { currency: 'BRL', balance: '300.000000' },
      { currency: 'EUR', balance: '200.000000' },
    ]);
  });

  it('a household never sees the balances of another', async () => {
    const mine = await makeHousehold(prisma, 'BAL-ISO-MINE');
    const theirs = await makeHousehold(prisma, 'BAL-ISO-THEIRS');
    await account(theirs.householdId, 'EUR', '999999', '2026-01-01');
    await account(mine.householdId, 'EUR', '10', '2026-01-01');
    const { balanceTrend } = await dashboard.summary(mine.householdId, OWNER, REFERENCE);
    expect(balanceOf(balanceTrend, '2026-11')).toEqual([{ currency: 'EUR', balance: '10.000000' }]);
  });
});
