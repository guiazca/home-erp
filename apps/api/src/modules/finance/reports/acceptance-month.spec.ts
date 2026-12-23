import { describe, expect, it } from 'vitest';
import { add, toMoneyString } from '../../../shared/money';
import { buildConsolidatedReport, type ReportTransaction } from './consolidated-report';

// Fully synthetic household month (I3). Every total must match the sum of its parts.
const A = 'owner-a';
const B = 'owner-b';

function tx(
  kind: string,
  day: number,
  owner: string,
  category: string | null,
  amount: string,
  currency = 'EUR',
  status = 'CLEARED',
): ReportTransaction {
  const sign = kind === 'INCOME' ? '' : '-';
  const catAmount = kind === 'INCOME' ? `-${amount}` : amount;
  const postings = [
    {
      accountId: `acc-${owner}`,
      accountOwnerId: owner,
      categoryId: null,
      categoryName: null,
      amount: `${sign}${amount}`,
      currency,
      baseAmount: null,
    },
    { accountId: null, accountOwnerId: null, categoryId: category, categoryName: category, amount: catAmount, currency, baseAmount: null },
  ];
  return { date: new Date(Date.UTC(2026, 10, day)), kind, status, postings };
}

const month: ReportTransaction[] = [
  tx('INCOME', 1, A, 'salary', '2000.00'),
  tx('INCOME', 2, B, 'salary', '1500.00'),
  tx('EXPENSE', 3, A, 'rent', '900.00'),
  tx('EXPENSE', 5, B, 'groceries', '120.40'),
  tx('EXPENSE', 12, A, 'groceries', '80.10'),
  tx('EXPENSE', 15, B, 'power', '60.00'),
  tx('EXPENSE', 20, A, 'power', '10.50'),
  tx('EXPENSE', 21, A, 'groceries', '-15.00'), // refund
  tx('TRANSFER', 22, A, null, '300.00'),
  tx('CARD_PAYMENT', 25, B, null, '250.00'),
  tx('EXPENSE', 26, B, 'leisure', '40.00', 'EUR', 'CANCELLED'),
  tx('EXPENSE', 27, B, 'groceries', '250.00', 'BRL'),
];

describe('acceptance: synthetic family month', () => {
  const r = buildConsolidatedReport(month, 'EUR');
  const sum = (xs: { total: string }[]) => toMoneyString(add(...xs.map((x) => x.total)));

  it('has the expected EUR totals, excluding transfers, card payments and cancelled', () => {
    const eur = r.byCurrency.find((c) => c.currency === 'EUR')!;
    expect(Number(eur.income)).toBe(3500);
    expect(Number(eur.expenses)).toBeCloseTo(900 + 120.4 + 80.1 + 60 + 10.5 - 15, 2);
    expect(Number(eur.net)).toBeCloseTo(3500 - 1156, 2);
  });

  it('keeps BRL separate and never adds it to EUR', () => {
    const brl = r.byCurrency.find((c) => c.currency === 'BRL')!;
    expect(Number(brl.expenses)).toBe(250);
    expect(r.unconvertedCount).toBe(1);
    expect(Number(r.expenses)).toBeCloseTo(900 + 120.4 + 80.1 + 60 + 10.5 - 15, 2);
  });

  it('category totals equal the expense total and the person totals', () => {
    expect(sum(r.expensesByCategory)).toBe(r.expenses);
    expect(sum(r.expensesByPerson)).toBe(r.expenses);
    expect(r.expensesByCategory.find((c) => c.categoryId === 'groceries')!.total).toBe('185.500000');
  });

  it('daily flow ends at the monthly net', () => {
    const last = r.dailyFlow[r.dailyFlow.length - 1]!;
    expect(Number(last.cumulativeNet)).toBeCloseTo(Number(r.net), 6);
  });
});
