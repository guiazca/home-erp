import { describe, expect, it, vi } from 'vitest';
import { buildConsolidatedReport, type ReportTransaction } from './consolidated-report';
import { ReportsService } from './reports.service';
import type { PrismaService } from '../prisma/prisma.service';

const ALICE = 'owner-a';
const BOB = 'owner-b';

function expense(owner: string, cat: string, amount: string, kind = 'EXPENSE'): ReportTransaction {
  return {
    kind,
    status: 'CLEARED',
    postings: [
      { accountId: `acc-${owner}`, accountOwnerId: owner, categoryId: null, categoryName: null, amount: `-${amount}`, currency: 'EUR', baseAmount: null },
      { accountId: null, accountOwnerId: null, categoryId: cat, categoryName: cat, amount, currency: 'EUR', baseAmount: null },
    ],
  };
}

describe('buildConsolidatedReport', () => {
  it('totals a category the same regardless of who paid', () => {
    const r = buildConsolidatedReport([expense(ALICE, 'power', '40.00'), expense(BOB, 'power', '35.50')], 'EUR');
    expect(r.expensesByCategory).toEqual([{ categoryId: 'power', name: 'power', total: '75.500000' }]);
    expect(r.expenses).toBe('75.500000');
  });

  it('person totals add up to the consolidated total', () => {
    const r = buildConsolidatedReport([expense(ALICE, 'a', '10'), expense(BOB, 'b', '5.25')], 'EUR');
    const sum = r.expensesByPerson.reduce((s, p) => s + Number(p.total), 0);
    expect(sum).toBeCloseTo(Number(r.expenses), 6);
  });

  it('ignores transfers, card payments and cancelled movements', () => {
    const cancelled = { ...expense(ALICE, 'a', '9'), status: 'CANCELLED' };
    const r = buildConsolidatedReport(
      [expense(ALICE, 'a', '100', 'TRANSFER'), expense(ALICE, 'a', '50', 'CARD_PAYMENT'), cancelled],
      'EUR',
    );
    expect(r.expenses).toBe('0.000000');
    expect(r.income).toBe('0.000000');
  });

  it('counts income (negative category posting) and net', () => {
    const income: ReportTransaction = {
      kind: 'INCOME',
      status: 'CLEARED',
      postings: [
        { accountId: 'x', accountOwnerId: ALICE, categoryId: null, categoryName: null, amount: '1000', currency: 'EUR', baseAmount: null },
        { accountId: null, accountOwnerId: null, categoryId: 'pay', categoryName: 'pay', amount: '-1000', currency: 'EUR', baseAmount: null },
      ],
    };
    const r = buildConsolidatedReport([income, expense(BOB, 'a', '200')], 'EUR');
    expect(r.net).toBe('800.000000');
  });

  it('nets a refund against its category and reports it', () => {
    const r = buildConsolidatedReport([expense(ALICE, 'a', '100'), expense(BOB, 'a', '-30')], 'EUR');
    expect(r.expensesByCategory[0]?.total).toBe('70.000000');
    expect(r.expenses).toBe('70.000000');
    expect(r.refunds).toBe('30.000000');
  });

  it('builds the daily flow with a running net, ordered by date', () => {
    const d1 = { ...expense(ALICE, 'a', '40'), date: new Date('2026-11-05T10:00:00Z') };
    const d2 = { ...expense(BOB, 'a', '10'), date: new Date('2026-11-02T10:00:00Z') };
    const r = buildConsolidatedReport([d1, d2], 'EUR');
    expect(r.dailyFlow.map((d) => d.date)).toEqual(['2026-11-02', '2026-11-05']);
    expect(r.dailyFlow[1]?.cumulativeNet).toBe('-50.000000');
  });

  it('skips foreign-currency movements without a base amount and reports them', () => {
    const usd = expense(ALICE, 'a', '10');
    usd.postings[1]!.currency = 'USD';
    const r = buildConsolidatedReport([usd], 'EUR');
    expect(r.unconvertedCount).toBe(1);
    expect(r.expenses).toBe('0.000000');
  });
});

describe('ReportsService household isolation', () => {
  it('filters every query by household', async () => {
    const findMany = vi.fn(() => []);
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => ({ baseCurrency: 'EUR' })) },
      transaction: { findMany },
    };
    await new ReportsService(prisma as unknown as PrismaService).monthly('hh-1', new Date('2026-11-10'));
    const args = findMany.mock.calls[0] as unknown as [{ where: { householdId: string } }];
    expect(args[0].where.householdId).toBe('hh-1');
    expect(prisma.household.findUniqueOrThrow.mock.calls[0]).toEqual([
      { where: { id: 'hh-1' }, select: { baseCurrency: true } },
    ]);
  });
});
