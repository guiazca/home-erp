import { add, negate, toDecimal, toMoneyString } from '../shared/money';
import type { ReportPosting, ReportTransaction } from '../reports/consolidated-report';

/** One active link, with what the reports need from both sides. */
export interface RefundEffect {
  creditTransactionId: string;
  /** Date of the credit: the month in which the refund counts. */
  creditDate: Date;
  amount: string;
  currency: string;
  /** Postings of the refunded expense: one category line plus the paying lines. */
  expensePostings: ReportPosting[];
}

/** `value * part / whole`, at the precision of the ledger. */
const scale = (value: string, part: string, whole: string) =>
  toMoneyString(toDecimal(value).times(part).dividedBy(whole).toDecimalPlaces(6));

/**
 * The refunded expense seen from the refund: a negative expense, dated like the
 * credit, in the category and on the accounts that paid the original. The last
 * paying line takes the rounding remainder so the parts add up exactly.
 */
function asNegativeExpense(effect: RefundEffect, credit: ReportTransaction): ReportTransaction | null {
  const category = effect.expensePostings.find((p) => p.categoryId !== null);
  if (!category) return null;
  const paying = effect.expensePostings.filter((p) => p.accountId !== null && p.currency === effect.currency);
  const paid = toMoneyString(negate(add(...paying.map((p) => p.amount)).toString()));
  let rest = toDecimal(effect.amount);
  const lines: ReportPosting[] = paying.map((line, index) => {
    const share = index === paying.length - 1 ? toMoneyString(rest) : scale(negate(line.amount).toString(), effect.amount, paid);
    rest = rest.minus(share);
    return { ...line, amount: share, baseAmount: null };
  });
  // A base value stored on the credit follows it; otherwise the reporting rate of
  // the credit date applies later, like for any other movement of that day.
  const income = credit.postings.find((p) => p.categoryId !== null);
  // Income lines are negative, so this is already the negative base of the refund.
  const baseAmount =
    income && income.baseAmount !== null ? scale(income.baseAmount, effect.amount, negate(income.amount).toString()) : null;
  return {
    date: effect.creditDate,
    kind: 'EXPENSE',
    status: 'CLEARED',
    postings: [
      ...lines,
      {
        ...category,
        amount: toMoneyString(negate(effect.amount).toString()),
        baseAmount,
      },
    ],
  };
}

/**
 * Applies the links to the movements of a period, in memory: the linked part of
 * a credit stops being income and reduces the expense it refunds. What is left
 * of the credit stays unidentified income. Nothing is persisted.
 */
export function applyRefundLinks(
  transactions: (ReportTransaction & { id?: string })[],
  effects: RefundEffect[],
): ReportTransaction[] {
  const byCredit = new Map<string, RefundEffect[]>();
  for (const e of effects) byCredit.set(e.creditTransactionId, [...(byCredit.get(e.creditTransactionId) ?? []), e]);

  return transactions.flatMap((t) => {
    const links = t.id ? byCredit.get(t.id) : undefined;
    if (!links || t.kind !== 'INCOME' || t.status === 'CANCELLED') return [t];
    const income = t.postings.find((p) => p.categoryId !== null);
    if (!income) return [t];

    const received = toMoneyString(negate(income.amount).toString());
    const linked = toMoneyString(add(...links.map((l) => l.amount)));
    const remaining = toDecimal(received).minus(linked);
    const refunds = links.flatMap((l) => asNegativeExpense(l, t) ?? []);
    if (!remaining.greaterThan(0)) return refunds;

    const left = toMoneyString(remaining);
    const reduced: ReportPosting = {
      ...income,
      amount: toMoneyString(negate(left).toString()),
      baseAmount: income.baseAmount === null ? null : scale(income.baseAmount, left, received),
    };
    return [{ ...t, postings: t.postings.map((p) => (p === income ? reduced : p)) }, ...refunds];
  });
}
