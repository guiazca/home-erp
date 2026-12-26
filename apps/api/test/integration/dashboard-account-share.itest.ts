/**
 * FIN-21: the dashboard counts a mixed payment by the part each account paid, as the monthly report
 * does. Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold, sumAmounts } from './helpers';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts } = connect();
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

/** One purchase of 40 EUR, paid 25 from A and 15 from B, booked to the expense category. */
async function mixedPurchase(tag: string) {
  const H = await makeHousehold(prisma, tag);
  const a = await account(H.householdId, 'Conta A');
  const b = await account(H.householdId, 'Conta B');
  await ledger.createTransaction({
    householdId: H.householdId,
    kind: 'EXPENSE',
    description: 'Compra paga em duas contas',
    date: day('2026-11-10'),
    postings: [
      { categoryId: H.expenseCategoryId, amount: '40.00', currency: 'EUR' },
      { accountId: a.id, amount: '-25.00', currency: 'EUR' },
      { accountId: b.id, amount: '-15.00', currency: 'EUR' },
    ],
  });
  return { H, a, b };
}

describe('dashboard: mixed payment counted by the part of each account (FIN-21)', () => {
  it('without a filter the purchase counts once, in full', async () => {
    const { H } = await mixedPurchase('DSM-ALL');
    const { month } = await dashboard.summary(H.householdId, OWNER, REFERENCE);
    expect(month.expense).toBe('40.000000');
  });

  it('by account A: only the 25 that A paid, not the whole 40', async () => {
    const { H, a } = await mixedPurchase('DSM-A');
    const { month, topCategories } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: a.id });
    expect(month.expense).toBe('25.000000');
    expect(topCategories.map((c) => c.amount)).toEqual(['25.000000']);
  });

  it('by account B: only the 15 that B paid', async () => {
    const { H, b } = await mixedPurchase('DSM-B');
    const { month } = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: b.id });
    expect(month.expense).toBe('15.000000');
  });

  it('the parts of the two accounts add up to the whole purchase', async () => {
    const { H, a, b } = await mixedPurchase('DSM-SUM');
    const byA = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: a.id });
    const byB = await dashboard.summary(H.householdId, OWNER, REFERENCE, { accountId: b.id });
    expect(sumAmounts([byA.month.expense, byB.month.expense]).toFixed(6)).toBe('40.000000');
  });
});
