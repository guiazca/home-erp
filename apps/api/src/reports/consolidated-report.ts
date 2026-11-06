import { add, negate, toDecimal, toMoneyString } from '../shared/money';

/** Minimal projection of a posting needed by the consolidated report. */
export interface ReportPosting {
  accountId: string | null;
  /** Owner of the posting's account (null = joint account). */
  accountOwnerId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  amount: string;
  currency: string;
  baseAmount: string | null;
}

export interface ReportTransaction {
  kind: string;
  status: string;
  postings: ReportPosting[];
}

export interface ConsolidatedReport {
  baseCurrency: string;
  income: string;
  expenses: string;
  net: string;
  expensesByCategory: { categoryId: string; name: string; total: string }[];
  /** Secondary view, derived from the owner of the paying account. */
  expensesByPerson: { ownerMembershipId: string | null; total: string }[];
  /** Movements skipped because no base-currency value is available. */
  unconvertedCount: number;
}

const COUNTED_KINDS = new Set(['EXPENSE', 'INCOME']);

function inBase(p: ReportPosting, baseCurrency: string): string | null {
  if (p.baseAmount !== null) return p.baseAmount;
  return p.currency === baseCurrency ? p.amount : null;
}

/**
 * Pure aggregation. Only EXPENSE/INCOME transactions count; transfers, card
 * payments, adjustments and cancelled movements never become income or
 * expense, so nothing is double counted. Expense category postings are
 * positive and income category postings negative (ledger convention).
 */
export function buildConsolidatedReport(
  transactions: ReportTransaction[],
  baseCurrency: string,
): ConsolidatedReport {
  let income = toDecimal('0');
  let expenses = toDecimal('0');
  let unconvertedCount = 0;
  const byCategory = new Map<string, { name: string; total: string }>();
  const byPerson = new Map<string | null, string>();

  for (const tx of transactions) {
    if (!COUNTED_KINDS.has(tx.kind) || tx.status === 'CANCELLED') continue;
    const categoryPosting = tx.postings.find((p) => p.categoryId !== null);
    const accountPosting = tx.postings.find((p) => p.accountId !== null);
    if (!categoryPosting) continue;
    const value = inBase(categoryPosting, baseCurrency);
    if (value === null) {
      unconvertedCount += 1;
      continue;
    }
    if (tx.kind === 'INCOME') {
      income = add(income, negate(value));
      continue;
    }
    expenses = add(expenses, value);
    const key = categoryPosting.categoryId!;
    const prev = byCategory.get(key);
    byCategory.set(key, {
      name: categoryPosting.categoryName ?? '',
      total: toMoneyString(add(prev?.total ?? '0', value)),
    });
    const owner = accountPosting?.accountOwnerId ?? null;
    byPerson.set(owner, toMoneyString(add(byPerson.get(owner) ?? '0', value)));
  }

  return {
    baseCurrency,
    income: toMoneyString(income),
    expenses: toMoneyString(expenses),
    net: toMoneyString(income.minus(expenses)),
    expensesByCategory: [...byCategory.entries()]
      .map(([categoryId, v]) => ({ categoryId, ...v }))
      .sort((a, b) => toDecimal(b.total).comparedTo(toDecimal(a.total))),
    expensesByPerson: [...byPerson.entries()].map(([ownerMembershipId, total]) => ({
      ownerMembershipId,
      total,
    })),
    unconvertedCount,
  };
}
