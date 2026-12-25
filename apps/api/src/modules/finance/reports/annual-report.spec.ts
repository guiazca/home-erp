import { describe, expect, it, vi } from 'vitest';
import { buildAnnualReport } from './annual-report';
import type { ReportTransaction } from './consolidated-report';
import { ReportsService } from './reports.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

function expense(date: string, owner: string, cat: string, amount: string, kind = 'EXPENSE'): ReportTransaction {
  return {
    date: new Date(`${date}T10:00:00Z`),
    kind,
    status: 'CLEARED',
    postings: [
      {
        accountId: `acc-${owner}`,
        accountOwnerId: owner,
        categoryId: null,
        categoryName: null,
        amount: `-${amount}`,
        currency: 'EUR',
        baseAmount: null,
      },
      { accountId: null, accountOwnerId: null, categoryId: cat, categoryName: cat, amount, currency: 'EUR', baseAmount: null },
    ],
  };
}

function income(date: string, amount: string): ReportTransaction {
  return {
    date: new Date(`${date}T10:00:00Z`),
    kind: 'INCOME',
    status: 'CLEARED',
    postings: [
      { accountId: 'x', accountOwnerId: 'a', categoryId: null, categoryName: null, amount, currency: 'EUR', baseAmount: null },
      {
        accountId: null,
        accountOwnerId: null,
        categoryId: 'pay',
        categoryName: 'pay',
        amount: `-${amount}`,
        currency: 'EUR',
        baseAmount: null,
      },
    ],
  };
}

/** A transfer without a fee: money between accounts, no category line. */
function plainTransfer(amount: string, date?: string): ReportTransaction {
  const line = (accountId: string, value: string) => ({
    accountId,
    accountOwnerId: null,
    categoryId: null,
    categoryName: null,
    amount: value,
    currency: 'EUR',
    baseAmount: null,
  });
  return {
    ...(date ? { date: new Date(`${date}T10:00:00Z`) } : {}),
    kind: 'TRANSFER',
    status: 'CLEARED',
    postings: [line('a', `-${amount}`), line('b', amount)],
  };
}

describe('buildAnnualReport', () => {
  const txs = [
    income('2026-01-31', '1000'),
    expense('2026-01-10', 'a', 'power', '40'),
    expense('2026-02-10', 'b', 'power', '35.50'),
    plainTransfer('100', '2026-02-11'),
    expense('2025-02-10', 'a', 'power', '30'),
  ];

  it('totals equal the sum of the months and ignore transfers', () => {
    const r = buildAnnualReport(txs, 2026, 'EUR');
    expect(r.months).toHaveLength(12);
    expect(r.months[0]?.net).toBe('960.000000');
    expect(r.months[1]?.expenses).toBe('35.500000');
    expect(r.expenses).toBe('75.500000');
    expect(r.income).toBe('1000.000000');
    expect(r.expensesByCategory).toEqual([
      { categoryId: 'power', name: 'power', total: '75.500000', gross: '75.500000', refunds: '0.000000' },
    ]);
  });

  it('accumulates the net through the year', () => {
    const r = buildAnnualReport(txs, 2026, 'EUR');
    expect(r.months[1]?.cumulativeNet).toBe('924.500000');
    expect(r.months[11]?.cumulativeNet).toBe('924.500000');
  });

  it('includes the previous year only when it has movements', () => {
    expect(buildAnnualReport(txs, 2026, 'EUR').previousYear?.expenses).toBe('30.000000');
    expect(buildAnnualReport(txs, 2025, 'EUR').previousYear).toBeNull();
  });
});

describe('ReportsService.annual household isolation', () => {
  it('filters the query by household and by the two-year window', async () => {
    const findMany = vi.fn(() => []);
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => ({ baseCurrency: 'EUR' })) },
      transaction: { findMany },
      refundLink: { findMany: vi.fn(() => []) },
    };
    await new ReportsService(prisma as unknown as PrismaService, { forPeriod: () => Promise.resolve([]) } as never).annual('hh-1', 2026, {
      role: 'OWNER',
      personId: null,
    });
    const args = findMany.mock.calls[0] as unknown as [{ where: { householdId: string; date: { gte: Date; lte: Date } } }];
    expect(args[0].where.householdId).toBe('hh-1');
    expect(args[0].where.date.gte.toISOString().slice(0, 10)).toBe('2025-01-01');
    expect(args[0].where.date.lte.toISOString().slice(0, 10)).toBe('2026-12-31');
  });
});

describe('buildAnnualReport per currency', () => {
  const t = (date: string, kind: string, amount: string, currency: string, baseAmount: string | null = null) => ({
    date: new Date(date),
    kind,
    status: 'CLEARED',
    postings: [
      {
        accountId: 'a',
        accountOwnerId: null,
        categoryId: null,
        categoryName: null,
        amount: kind === 'INCOME' ? amount : `-${amount}`,
        currency,
        baseAmount: null,
      },
      {
        accountId: null,
        accountOwnerId: null,
        categoryId: 'c1',
        categoryName: 'Luz',
        amount: kind === 'INCOME' ? `-${amount}` : amount,
        currency,
        baseAmount,
      },
    ],
  });

  it('keeps EUR and BRL apart per month and per year, with the previous year, and lists unconverted values', () => {
    const r = buildAnnualReport(
      [
        t('2026-01-10', 'EXPENSE', '100.00', 'EUR'),
        t('2026-02-10', 'INCOME', '2000.00', 'EUR'),
        t('2026-02-11', 'EXPENSE', '300.00', 'BRL'),
        t('2026-03-01', 'EXPENSE', '50.00', 'BRL', '8.00'),
        t('2025-12-01', 'EXPENSE', '70.00', 'BRL'),
      ],
      2026,
      'EUR',
    );
    const eur = r.byCurrency.find((c) => c.currency === 'EUR')!;
    const brl = r.byCurrency.find((c) => c.currency === 'BRL')!;
    expect(eur.expenses).toBe('100.000000');
    expect(eur.income).toBe('2000.000000');
    expect(brl.expenses).toBe('350.000000');
    expect(brl.months[1]!.expenses).toBe('300.000000');
    expect(brl.months[2]!.expenses).toBe('50.000000');
    expect(brl.previousYear!.expenses).toBe('70.000000');
    expect(eur.previousYear).toBeNull();
    // Base totals: only the movement with a base amount (8.00) + EUR ones.
    expect(r.expenses).toBe('108.000000');
    expect(r.unconvertedCount).toBe(1);
    expect(r.unconverted[0]!.expenses).toBe('300.000000');
  });
});
