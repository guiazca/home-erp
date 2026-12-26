import { describe, expect, it } from 'vitest';
import { applyRefundLinks, type RefundEffect } from './refund-effects';
import { buildConsolidatedReport, restrictToOwner, type ReportPosting, type ReportTransaction } from '../reports/consolidated-report';
import { add } from '../../../shared/money';

const line = (over: Partial<ReportPosting>): ReportPosting => ({
  accountId: null,
  accountOwnerId: null,
  categoryId: null,
  categoryName: null,
  amount: '0',
  currency: 'EUR',
  baseAmount: null,
  ...over,
});

/** Expense of `amount` in category `cat`, paid by the given (account, owner, amount) lines. */
const expensePostings = (cat: string, amount: string, paying: [string, string, string][]) => [
  line({ categoryId: cat, categoryName: cat, amount }),
  ...paying.map(([accountId, accountOwnerId, paid]) => line({ accountId, accountOwnerId, amount: `-${paid}` })),
];

const expense = (cat: string, amount: string, owner = 'ana'): ReportTransaction => ({
  id: `e-${cat}`,
  date: new Date('2026-11-02'),
  kind: 'EXPENSE',
  status: 'CLEARED',
  postings: expensePostings(cat, amount, [[`acc-${owner}`, owner, amount]]),
});

const credit = (amount: string, owner = 'ana', baseAmount: string | null = null): ReportTransaction => ({
  id: 'credit',
  date: new Date('2026-11-10'),
  kind: 'INCOME',
  status: 'CLEARED',
  postings: [
    line({ accountId: `acc-${owner}`, accountOwnerId: owner, amount }),
    line({
      categoryId: 'income',
      categoryName: 'Receitas',
      amount: `-${amount}`,
      baseAmount: baseAmount === null ? null : `-${baseAmount}`,
    }),
  ],
});

const effect = (amount: string, postings: ReportPosting[]): RefundEffect => ({
  creditTransactionId: 'credit',
  creditDate: new Date('2026-11-10'),
  amount,
  currency: 'EUR',
  expensePostings: postings,
});

describe('applyRefundLinks', () => {
  const coat = expense('roupa', '100');

  it('turns the linked part into a refund and leaves the excess as income', () => {
    const report = buildConsolidatedReport(applyRefundLinks([coat, credit('130')], [effect('100', coat.postings)]), 'EUR');
    expect(report).toMatchObject({
      income: '30.000000',
      grossExpenses: '100.000000',
      refunds: '100.000000',
      expenses: '0.000000',
      net: '30.000000',
    });
    expect(report.expensesByCategory).toEqual([
      { categoryId: 'roupa', name: 'roupa', total: '0.000000', gross: '100.000000', refunds: '100.000000' },
    ]);
  });

  it('does not change the net of the household, only what is income and what is expense', () => {
    const before = buildConsolidatedReport([coat, credit('130')], 'EUR');
    const after = buildConsolidatedReport(applyRefundLinks([coat, credit('130')], [effect('60', coat.postings)]), 'EUR');
    expect(after.net).toBe(before.net);
    expect([after.income, after.expenses, after.refunds]).toEqual(['70.000000', '40.000000', '60.000000']);
  });

  it('a refund of an older expense makes the category negative in the month of the credit', () => {
    const report = buildConsolidatedReport(applyRefundLinks([credit('100')], [effect('100', coat.postings)]), 'EUR');
    expect(report).toMatchObject({ income: '0.000000', grossExpenses: '0.000000', refunds: '100.000000', expenses: '-100.000000' });
  });

  it('splits one credit over several expenses', () => {
    const shoes = expense('calcado', '50');
    const report = buildConsolidatedReport(
      applyRefundLinks([coat, shoes, credit('150')], [effect('100', coat.postings), effect('50', shoes.postings)]),
      'EUR',
    );
    expect(report).toMatchObject({ income: '0.000000', expenses: '0.000000', refunds: '150.000000' });
  });

  it('splits a mixed payment between the people who paid, to the last cent', () => {
    const mixed = expensePostings('mercado', '30', [
      ['a1', 'ana', '10'],
      ['a2', 'rui', '20'],
    ]);
    const original: ReportTransaction = { id: 'e', date: new Date('2026-11-02'), kind: 'EXPENSE', status: 'CLEARED', postings: mixed };
    const applied = applyRefundLinks([original, credit('10', 'rui')], [effect('10', mixed)]);
    const household = buildConsolidatedReport(applied, 'EUR');
    const total = (rows: { total: string }[]) => add(...rows.map((r) => r.total)).toFixed(6);
    expect(total(household.expensesByPerson)).toBe('20.000000');
    const ana = buildConsolidatedReport(restrictToOwner(applied, 'ana'), 'EUR');
    const rui = buildConsolidatedReport(restrictToOwner(applied, 'rui'), 'EUR');
    expect([ana.expenses, rui.expenses]).toEqual(['6.666667', '13.333333']);
  });

  it('the refund follows who paid the expense; the income leaves whoever received the credit', () => {
    const applied = applyRefundLinks([coat, credit('100', 'rui')], [effect('100', coat.postings)]);
    const ana = buildConsolidatedReport(restrictToOwner(applied, 'ana'), 'EUR');
    const rui = buildConsolidatedReport(restrictToOwner(applied, 'rui'), 'EUR');
    expect([ana.expenses, ana.income, rui.expenses, rui.income]).toEqual(['0.000000', '0.000000', '0.000000', '0.000000']);
  });

  it('carries a stored base value of the credit proportionally', () => {
    const applied = applyRefundLinks([credit('100', 'ana', '90')], [effect('25', coat.postings)]);
    expect(applied.map((t) => t.postings.find((p) => p.categoryId)!.baseAmount)).toEqual(['-67.500000', '-22.500000']);
  });

  it('without links nothing changes', () => {
    const input = [coat, credit('100')];
    expect(applyRefundLinks(input, [])).toEqual(input);
  });
});
