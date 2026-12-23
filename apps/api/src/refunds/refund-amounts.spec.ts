import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { chronologyProblem, creditProblem, expenseAmounts, expenseProblem, purchaseDateOf, type AmountsRow } from './refund-amounts';

/*
 * The rules a refund must satisfy before any money is linked (C10 and the single-category
 * and single-amount rules). Each refusal has its own catalog code. Values are written by hand.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dec = (v: string) => new Prisma.Decimal(v);

const posting = (over: { accountId?: string | null; categoryId?: string | null; amount: string; currency?: string }) => ({
  accountId: over.accountId ?? null,
  categoryId: over.categoryId ?? null,
  amount: dec(over.amount),
  currency: over.currency ?? 'EUR',
});

const row = (over: Partial<AmountsRow> & Record<string, unknown> = {}): AmountsRow =>
  ({
    id: 't1',
    kind: 'EXPENSE',
    status: 'CLEARED',
    date: D('2026-03-10'),
    description: 'Mercearia',
    reversalOfId: null,
    postings: [posting({ accountId: 'acc-1', amount: '-100' }), posting({ categoryId: 'cat-food', amount: '100' })],
    reversals: [],
    refundsReceived: [],
    refundsGiven: [],
    installment: null,
    ...over,
  }) as unknown as AmountsRow;

describe('purchaseDateOf: when the thing was bought', () => {
  it('is the purchase date of the installment plan when there is one, not the due date of the installment', () => {
    const plan = { plan: { purchaseDate: D('2026-01-05') } };
    expect(purchaseDateOf({ date: D('2026-03-10'), installment: plan })).toEqual(D('2026-01-05'));
  });

  it('is the transaction date when it is not an installment', () => {
    expect(purchaseDateOf({ date: D('2026-03-10'), installment: null })).toEqual(D('2026-03-10'));
  });
});

describe('chronologyProblem (C10): money cannot refund a purchase that had not happened yet', () => {
  const expense = { date: D('2026-03-10'), installment: null, description: 'Mercearia' };

  it('refuses a credit dated before the purchase, naming both dates', () => {
    expect(chronologyProblem({ date: D('2026-03-09') }, expense)).toEqual({
      code: 'REFUND_CREDIT_BEFORE_PURCHASE',
      params: { creditDate: '2026-03-09', description: 'Mercearia', purchaseDate: '2026-03-10' },
    });
  });

  it('accepts a credit on the same day as the purchase', () => {
    expect(chronologyProblem({ date: D('2026-03-10') }, expense)).toBeNull();
  });

  it("measures an installment from the plan's purchase date, so a credit before the installment is fine", () => {
    const installment = {
      date: D('2026-06-10'),
      installment: { sequence: 2, plan: { id: 'plan-1', installmentCount: 3, purchaseDate: D('2026-01-05') } },
      description: 'TV',
    };
    expect(chronologyProblem({ date: D('2026-02-01') }, installment)).toBeNull();
    expect(chronologyProblem({ date: D('2026-01-04') }, installment)?.code).toBe('REFUND_CREDIT_BEFORE_PURCHASE');
  });
});

describe('expenseProblem: what makes an expense not refundable', () => {
  it('accepts an active expense with one category line of money out', () => {
    expect(expenseProblem(row())).toBeNull();
  });

  it('refuses a movement that is not an expense', () => {
    expect(expenseProblem(row({ kind: 'INCOME' }))).toEqual({ code: 'REFUND_EXPENSE_NOT_EXPENSE' });
  });

  it('refuses a cancelled or planned expense', () => {
    expect(expenseProblem(row({ status: 'CANCELLED' }))).toEqual({ code: 'REFUND_EXPENSE_NOT_ACTIVE' });
    expect(expenseProblem(row({ status: 'PLANNED' }))).toEqual({ code: 'REFUND_EXPENSE_NOT_ACTIVE' });
  });

  it('refuses a reversal, which is not refundable itself', () => {
    expect(expenseProblem(row({ reversalOfId: 'orig' }))).toEqual({ code: 'REFUND_REVERSAL_NOT_REFUNDABLE' });
  });

  it('refuses an expense split over two categories, and one with no amount in its category', () => {
    const two = row({
      postings: [
        posting({ accountId: 'acc-1', amount: '-100' }),
        posting({ categoryId: 'c1', amount: '60' }),
        posting({ categoryId: 'c2', amount: '40' }),
      ],
    });
    const zero = row({ postings: [posting({ accountId: 'acc-1', amount: '0' }), posting({ categoryId: 'c1', amount: '0' })] });

    expect(expenseProblem(two)).toEqual({ code: 'REFUND_EXPENSE_SINGLE_CATEGORY' });
    expect(expenseProblem(zero)).toEqual({ code: 'REFUND_EXPENSE_SINGLE_CATEGORY' });
  });
});

describe('expenseAmounts: what can still be linked', () => {
  it('is the gross less what was reversed and what is already linked', () => {
    // 100 gross; a reversal returned 15 (its category line is -15); 25 already linked.
    const out = expenseAmounts(
      row({
        reversals: [{ postings: [{ amount: dec('-15') }] }],
        refundsReceived: [{ amount: dec('25') }],
      }),
    );

    expect(out.currency).toBe('EUR');
    expect(out.gross.toString()).toBe('100');
    expect(out.reversed.toString()).toBe('15');
    expect(out.linked.toString()).toBe('25');
    expect(out.eligible.toString()).toBe('60');
  });

  it('has nothing eligible once the whole amount is reversed or linked', () => {
    const out = expenseAmounts(row({ refundsReceived: [{ amount: dec('100') }] }));
    expect(out.eligible.toString()).toBe('0');
  });
});

describe('creditProblem: what makes a credit not usable as a refund', () => {
  const credit = (postings: ReturnType<typeof posting>[], over: Partial<AmountsRow> = {}) => row({ kind: 'INCOME', postings, ...over });

  it('accepts an active income with one money line in', () => {
    expect(creditProblem(credit([posting({ accountId: 'acc-1', amount: '40' }), posting({ categoryId: 'c', amount: '-40' })]))).toBeNull();
  });

  it('refuses a movement that is not income', () => {
    expect(creditProblem(row({ kind: 'EXPENSE' }))).toEqual({ code: 'REFUND_CREDIT_NOT_INCOME' });
  });

  it('refuses a cancelled or planned income', () => {
    expect(creditProblem(credit([posting({ accountId: 'a', amount: '40' })], { status: 'CANCELLED' }))).toEqual({
      code: 'REFUND_CREDIT_NOT_ACTIVE',
    });
  });

  it('refuses an income with two money lines, or with no money coming in', () => {
    const two = credit([posting({ accountId: 'a', amount: '20' }), posting({ accountId: 'b', amount: '20' })]);
    const none = credit([posting({ accountId: 'a', amount: '0' })]);

    expect(creditProblem(two)).toEqual({ code: 'REFUND_CREDIT_SINGLE_AMOUNT' });
    expect(creditProblem(none)).toEqual({ code: 'REFUND_CREDIT_SINGLE_AMOUNT' });
  });
});
