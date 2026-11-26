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
  /** Transaction date; used for the daily flow of the month. */
  date?: Date;
  kind: string;
  status: string;
  postings: ReportPosting[];
}

/** Totals in one original currency. Currencies are never added together. */
export interface CurrencyReport {
  currency: string;
  income: string;
  expenses: string;
  net: string;
  refunds: string;
  expensesByCategory: { categoryId: string; name: string; total: string }[];
}

export interface ConsolidatedReport {
  baseCurrency: string;
  /** Totals per original currency; includes movements without any base-currency value. */
  byCurrency: CurrencyReport[];
  /** Original-currency totals of the movements counted in `unconvertedCount`. */
  unconverted: { currency: string; income: string; expenses: string }[];
  income: string;
  expenses: string;
  net: string;
  expensesByCategory: { categoryId: string; name: string; total: string }[];
  /** Secondary view, derived from the owner of the paying account. */
  expensesByPerson: { ownerMembershipId: string | null; total: string }[];
  /** Refunds: negative EXPENSE amounts, already netted out of `expenses` (shown as a positive value). */
  refunds: string;
  /** Per-day income/expenses with the running net, ordered by date (YYYY-MM-DD). */
  dailyFlow: { date: string; income: string; expenses: string; cumulativeNet: string }[];
  /** Movements skipped because no base-currency value is available. */
  unconvertedCount: number;
}

const COUNTED_KINDS = new Set(['EXPENSE', 'INCOME']);

function inBase(p: ReportPosting, baseCurrency: string): string | null {
  if (p.baseAmount !== null) return p.baseAmount;
  return p.currency === baseCurrency ? p.amount : null;
}

/** Account lines that paid the category line: same currency (excludes FX counterpart legs). */
function payingLines(tx: ReportTransaction, currency: string): ReportPosting[] {
  return tx.postings.filter((p) => p.accountId !== null && p.currency === currency);
}

/**
 * Person view. A movement paid by one account is kept whole when that account
 * belongs to the person. A mixed payment is reduced to the share the person's
 * accounts paid, so the same expense is never counted in two person views.
 */
export function restrictToOwner(
  transactions: ReportTransaction[],
  ownerMembershipId: string,
): ReportTransaction[] {
  const mine = (p: ReportPosting) => p.accountId !== null && p.accountOwnerId === ownerMembershipId;
  return transactions.flatMap((tx) => {
    if (!tx.postings.some(mine)) return [];
    const category = tx.postings.find((p) => p.categoryId !== null);
    if (tx.kind !== 'EXPENSE' || !category) return [tx];
    const lines = payingLines(tx, category.currency);
    const own = lines.filter(mine);
    if (lines.length <= 1 || own.length === lines.length) return [tx];
    const amount = negate(add(...own.map((p) => p.amount)).toString());
    const ratio = amount.dividedBy(toDecimal(category.amount));
    const scaled: ReportPosting = {
      ...category,
      amount: toMoneyString(amount),
      baseAmount:
        category.baseAmount === null
          ? null
          : toMoneyString(toDecimal(category.baseAmount).times(ratio).toDecimalPlaces(6)),
    };
    return [{ ...tx, postings: [...own, scaled] }];
  });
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
  let refunds = toDecimal('0');
  const byDay = new Map<string, { income: string; expenses: string }>();
  const byCategory = new Map<string, { name: string; total: string }>();
  const byPerson = new Map<string | null, string>();
  type Bucket = {
    income: string;
    expenses: string;
    refunds: string;
    cats: Map<string, { name: string; total: string }>;
  };
  const cur = new Map<string, Bucket>();
  const unconv = new Map<string, { income: string; expenses: string }>();

  for (const tx of transactions) {
    if (!COUNTED_KINDS.has(tx.kind) || tx.status === 'CANCELLED') continue;
    const categoryPosting = tx.postings.find((p) => p.categoryId !== null);
    const accountPosting = tx.postings.find((p) => p.accountId !== null);
    if (!categoryPosting) continue;
    // Original-currency totals: always computed, whatever the exchange rates.
    const ccy = categoryPosting.currency;
    const bucket: Bucket = cur.get(ccy) ?? { income: '0', expenses: '0', refunds: '0', cats: new Map() };
    if (tx.kind === 'INCOME') {
      bucket.income = toMoneyString(add(bucket.income, negate(categoryPosting.amount)));
    } else {
      bucket.expenses = toMoneyString(add(bucket.expenses, categoryPosting.amount));
      if (toDecimal(categoryPosting.amount).isNegative()) {
        bucket.refunds = toMoneyString(add(bucket.refunds, negate(categoryPosting.amount)));
      }
      const c = bucket.cats.get(categoryPosting.categoryId!);
      bucket.cats.set(categoryPosting.categoryId!, {
        name: categoryPosting.categoryName ?? '',
        total: toMoneyString(add(c?.total ?? '0', categoryPosting.amount)),
      });
    }
    cur.set(ccy, bucket);

    const value = inBase(categoryPosting, baseCurrency);
    if (value === null) {
      unconvertedCount += 1;
      const u = unconv.get(ccy) ?? { income: '0', expenses: '0' };
      if (tx.kind === 'INCOME') u.income = toMoneyString(add(u.income, negate(categoryPosting.amount)));
      else u.expenses = toMoneyString(add(u.expenses, categoryPosting.amount));
      unconv.set(ccy, u);
      continue;
    }
    const day = tx.date ? tx.date.toISOString().slice(0, 10) : null;
    const dayTotals = day ? (byDay.get(day) ?? { income: '0', expenses: '0' }) : null;
    if (tx.kind === 'INCOME') {
      if (day && dayTotals) {
        byDay.set(day, { ...dayTotals, income: toMoneyString(add(dayTotals.income, negate(value))) });
      }
      income = add(income, negate(value));
      continue;
    }
    expenses = add(expenses, value);
    if (toDecimal(value).isNegative()) refunds = add(refunds, negate(value));
    if (day && dayTotals) {
      byDay.set(day, { ...dayTotals, expenses: toMoneyString(add(dayTotals.expenses, value)) });
    }
    const key = categoryPosting.categoryId!;
    const prev = byCategory.get(key);
    byCategory.set(key, {
      name: categoryPosting.categoryName ?? '',
      total: toMoneyString(add(prev?.total ?? '0', value)),
    });
    const addToPerson = (owner: string | null, share: string) =>
      byPerson.set(owner, toMoneyString(add(byPerson.get(owner) ?? '0', share)));
    const lines = payingLines(tx, ccy);
    if (lines.length <= 1) {
      addToPerson(accountPosting?.accountOwnerId ?? null, value);
    } else {
      // Mixed payment: split in proportion to what each account paid; the last
      // line takes the rounding remainder so the parts add up exactly.
      let remaining = toDecimal(value);
      lines.forEach((line, index) => {
        const share =
          index === lines.length - 1
            ? remaining
            : toDecimal(value)
                .times(toDecimal(line.amount).negated())
                .dividedBy(toDecimal(categoryPosting.amount))
                .toDecimalPlaces(6);
        remaining = remaining.minus(share);
        addToPerson(line.accountOwnerId, share.toString());
      });
    }
  }

  let running = toDecimal('0');
  const dailyFlow = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => {
      running = running.plus(d.income).minus(d.expenses);
      return { date, ...d, cumulativeNet: toMoneyString(running) };
    });

  const byCurrency: CurrencyReport[] = [...cur.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, b]) => ({
      currency,
      income: b.income,
      expenses: b.expenses,
      net: toMoneyString(toDecimal(b.income).minus(b.expenses)),
      refunds: b.refunds,
      expensesByCategory: [...b.cats.entries()]
        .map(([categoryId, v]) => ({ categoryId, ...v }))
        .sort((x, y) => toDecimal(y.total).comparedTo(toDecimal(x.total))),
    }));

  return {
    baseCurrency,
    byCurrency,
    unconverted: [...unconv.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, u]) => ({ currency, ...u })),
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
    refunds: toMoneyString(refunds),
    dailyFlow,
    unconvertedCount,
  };
}
