import type { Prisma } from '@prisma/client';
import { add, toDecimal, toMoneyString } from '../../../shared/money';
import { noHiddenPostings } from '../../../platform/visibility/holder-visibility';
import type { RefundEffect } from './refund-effects';

/**
 * Optional narrowing of a dashboard read. Only the expense side of a link is narrowed:
 * the account and category of a refund are those of the expense it reduces.
 */
export interface RefundScope {
  accountId?: string;
  categoryId?: string;
}

/** Links that count in a period: active, with the credit active and dated in it. */
const countedIn = (
  householdId: string,
  from: Date,
  to: Date,
  hidden: readonly string[],
  scope: RefundScope = {},
): Prisma.RefundLinkWhereInput => ({
  householdId,
  unlinkedAt: null,
  credit: { householdId, kind: 'INCOME', status: { not: 'CANCELLED' }, date: { gte: from, lte: to } },
  expense: {
    householdId,
    status: { not: 'CANCELLED' },
    ...(scope.accountId ? { postings: { some: { accountId: scope.accountId } } } : {}),
  },
  // A link with either side on a hidden account is left out for this viewer (ADR-0050).
  AND: hidden.length === 0 ? [] : [{ credit: noHiddenPostings(hidden) }, { expense: noHiddenPostings(hidden) }],
});

/** Everything the consolidated reports need to apply the links of a period. */
export async function loadRefundEffects(
  db: Prisma.TransactionClient,
  householdId: string,
  from: Date,
  to: Date,
  hidden: readonly string[],
): Promise<RefundEffect[]> {
  const rows = await db.refundLink.findMany({
    where: countedIn(householdId, from, to, hidden),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      creditTransactionId: true,
      amount: true,
      currency: true,
      credit: { select: { date: true } },
      expense: {
        select: {
          postings: {
            select: {
              accountId: true,
              categoryId: true,
              amount: true,
              currency: true,
              account: { select: { holderPersonId: true } },
              category: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  return rows.map((r) => ({
    creditTransactionId: r.creditTransactionId,
    creditDate: r.credit.date,
    amount: r.amount.toString(),
    currency: r.currency,
    expensePostings: r.expense.postings.map((p) => ({
      accountId: p.accountId,
      accountOwnerId: p.account?.holderPersonId ?? null,
      categoryId: p.categoryId,
      categoryName: p.category?.name ?? null,
      amount: p.amount.toString(),
      currency: p.currency,
      baseAmount: null,
    })),
  }));
}

export interface CategoryRefund {
  categoryId: string;
  currency: string;
  amount: string;
  /** False when an account scope leaves the credit outside the scope: it is not in the income rows. */
  creditCounted: boolean;
}

/** Linked refunds of a period, per expense category (current one) and currency. */
export async function refundsByCategory(
  db: Prisma.TransactionClient,
  householdId: string,
  from: Date,
  to: Date,
  hidden: readonly string[],
  scope: RefundScope = {},
): Promise<CategoryRefund[]> {
  const rows = await db.refundLink.findMany({
    where: countedIn(householdId, from, to, hidden, scope),
    select: {
      amount: true,
      currency: true,
      credit: { select: { postings: { select: { accountId: true } } } },
      expense: {
        select: { postings: { where: { categoryId: scope.categoryId ?? { not: null } }, select: { categoryId: true } } },
      },
    },
  });
  const totals = new Map<string, CategoryRefund>();
  for (const row of rows) {
    const categoryId = row.expense.postings[0]?.categoryId;
    if (!categoryId) continue;
    const creditCounted = !scope.accountId || row.credit.postings.some((p) => p.accountId === scope.accountId);
    const key = `${row.currency}|${categoryId}|${creditCounted}`;
    const current = totals.get(key)?.amount ?? '0';
    totals.set(key, { categoryId, currency: row.currency, amount: toMoneyString(add(current, row.amount.toString())), creditCounted });
  }
  return [...totals.values()];
}

/** Sum per currency. */
export function totalPerCurrency(rows: CategoryRefund[]): Map<string, string> {
  const totals = new Map<string, string>();
  for (const r of rows) totals.set(r.currency, toMoneyString(add(totals.get(r.currency) ?? toDecimal('0'), r.amount)));
  return totals;
}
