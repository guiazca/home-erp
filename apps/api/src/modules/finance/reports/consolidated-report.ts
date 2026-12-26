import { add, negate, toDecimal, toMoneyString } from '../../../shared/money';
import { isCounted } from '../ledger/counted-movements';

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
  /** Needed to apply refund links to the credit they identify. */
  id?: string;
  /** Transaction date; used for the daily flow of the month. */
  date?: Date;
  kind: string;
  status: string;
  postings: ReportPosting[];
}

/** Expenses of one category: `total` is net, `gross − refunds`. */
export interface CategoryTotal {
  categoryId: string;
  name: string;
  total: string;
  gross: string;
  refunds: string;
}

/** Totals in one original currency. Currencies are never added together. */
export interface CurrencyReport {
  currency: string;
  income: string;
  /** Net expenses: gross minus refunds. */
  expenses: string;
  grossExpenses: string;
  net: string;
  refunds: string;
  expensesByCategory: CategoryTotal[];
}

export interface ConsolidatedReport {
  baseCurrency: string;
  /** Totals per original currency; includes movements without any base-currency value. */
  byCurrency: CurrencyReport[];
  /** Original-currency totals of the movements counted in `unconvertedCount`. */
  unconverted: { currency: string; income: string; expenses: string }[];
  income: string;
  /** Net expenses: gross minus refunds. */
  expenses: string;
  grossExpenses: string;
  net: string;
  expensesByCategory: CategoryTotal[];
  /** Secondary view, derived from the owner of the paying account. */
  expensesByPerson: { personId: string | null; total: string }[];
  /**
   * Refunds already netted out of `expenses`, as a positive value: reversals of a
   * purchase and the linked part of credits (ADR-0019).
   */
  refunds: string;
  /** Per-day income/expenses with the running net, ordered by date (YYYY-MM-DD). */
  dailyFlow: { date: string; income: string; expenses: string; cumulativeNet: string }[];
  /** Movements skipped because no base-currency value is available. */
  unconvertedCount: number;
}

const COUNTED_KINDS = new Set(['EXPENSE', 'INCOME']);

/**
 * A transfer is neither income nor expense, but its fee is a real cost (D15): the
 * only category line a transfer can have. A transfer without one stays out.
 */
const countsAsExpense = (tx: ReportTransaction) => tx.kind === 'TRANSFER' && tx.postings.some((p) => p.categoryId !== null);

type Categories = Map<string, { name: string; total: string; refunds: string }>;

/** Adds one category line: negative amounts are refunds. */
function addToCategory(map: Categories, key: string, name: string, amount: string): void {
  const previous = map.get(key);
  const refund = toDecimal(amount).isNegative() ? negate(amount).toString() : '0';
  map.set(key, {
    name,
    total: toMoneyString(add(previous?.total ?? '0', amount)),
    refunds: toMoneyString(add(previous?.refunds ?? '0', refund)),
  });
}

const categoryList = (map: Categories): CategoryTotal[] =>
  [...map.entries()]
    .map(([categoryId, v]) => ({ categoryId, ...v, gross: toMoneyString(add(v.total, v.refunds)) }))
    .sort((x, y) => toDecimal(y.total).comparedTo(toDecimal(x.total)));

function inBase(p: ReportPosting, baseCurrency: string): string | null {
  if (p.baseAmount !== null) return p.baseAmount;
  return p.currency === baseCurrency ? p.amount : null;
}

/** Account lines that paid the category line: same currency (excludes FX counterpart legs). */
function payingLines(tx: ReportTransaction, currency: string): ReportPosting[] {
  return tx.postings.filter((p) => p.accountId !== null && p.currency === currency);
}

/**
 * Keeps the movements paid by the postings `paidBy` selects. A movement paid
 * wholly by them is kept whole; a mixed payment is reduced to their share, so the
 * same expense is never counted in two views. A fee belongs to who paid it.
 */
function restrictToPayer(transactions: ReportTransaction[], paidBy: (p: ReportPosting) => boolean): ReportTransaction[] {
  return transactions.flatMap((tx) => {
    if (!tx.postings.some(paidBy)) return [];
    const category = tx.postings.find((p) => p.categoryId !== null);
    if (countsAsExpense(tx)) {
      return tx.postings.some((p) => paidBy(p) && p.currency === category!.currency && toDecimal(p.amount).isNegative()) ? [tx] : [];
    }
    if (tx.kind !== 'EXPENSE' || !category) return [tx];
    const lines = payingLines(tx, category.currency);
    const own = lines.filter(paidBy);
    if (lines.length <= 1 || own.length === lines.length) return [tx];
    const amount = negate(add(...own.map((p) => p.amount)).toString());
    const ratio = amount.dividedBy(toDecimal(category.amount));
    const scaled: ReportPosting = {
      ...category,
      amount: toMoneyString(amount),
      baseAmount: category.baseAmount === null ? null : toMoneyString(toDecimal(category.baseAmount).times(ratio).toDecimalPlaces(6)),
    };
    return [{ ...tx, postings: [...own, scaled] }];
  });
}

/**
 * Person view: movements paid from accounts owned by that holder (pessoa titular).
 * Joint accounts (no owner) belong to nobody here.
 */
export function restrictToOwner(transactions: ReportTransaction[], personId: string): ReportTransaction[] {
  return restrictToPayer(transactions, (p) => p.accountId !== null && p.accountOwnerId === personId);
}

/** Account view: movements paid from one account or card (a mixed payment keeps that share). */
export function restrictToAccount(transactions: ReportTransaction[], accountId: string): ReportTransaction[] {
  return restrictToPayer(transactions, (p) => p.accountId === accountId);
}

/** The category line a movement is reported by: the first one carrying a category. */
const reportedLine = (tx: ReportTransaction) => tx.postings.find((p) => p.categoryId !== null);

/** Category view: movements whose reported category is `categoryId`. */
export function restrictToCategory(transactions: ReportTransaction[], categoryId: string): ReportTransaction[] {
  return transactions.filter((tx) => reportedLine(tx)?.categoryId === categoryId);
}

/**
 * Currency view: movements whose reported amount is in `currency`. Other
 * currencies are left out, so the report never mixes them.
 */
export function restrictToCurrency(transactions: ReportTransaction[], currency: string): ReportTransaction[] {
  return transactions.filter((tx) => reportedLine(tx)?.currency === currency);
}

/**
 * Pure aggregation. Only EXPENSE/INCOME transactions and transfer fees count;
 * transferred amounts, card payments, adjustments and cancelled movements never become income or
 * expense, so nothing is double counted. Expense category postings are
 * positive and income category postings negative (ledger convention).
 */
export function buildConsolidatedReport(transactions: ReportTransaction[], baseCurrency: string): ConsolidatedReport {
  let income = toDecimal('0');
  let expenses = toDecimal('0');
  let unconvertedCount = 0;
  let refunds = toDecimal('0');
  const byDay = new Map<string, { income: string; expenses: string }>();
  const byCategory: Categories = new Map();
  const byPerson = new Map<string | null, string>();
  type Bucket = {
    income: string;
    expenses: string;
    refunds: string;
    cats: Categories;
  };
  const cur = new Map<string, Bucket>();
  const unconv = new Map<string, { income: string; expenses: string }>();

  for (const counted of transactions) {
    const tx = countsAsExpense(counted) ? { ...counted, kind: 'EXPENSE' } : counted;
    if (!COUNTED_KINDS.has(tx.kind) || !isCounted(tx.status)) continue;
    const categoryPosting = tx.postings.find((p) => p.categoryId !== null);
    const accountPosting = tx.postings.find((p) => p.accountId !== null);
    if (!categoryPosting) continue;
    // Original-currency totals: always computed, whatever the exchange rates.
    const ccy = categoryPosting.currency;
    const zero = toMoneyString('0');
    const bucket: Bucket = cur.get(ccy) ?? { income: zero, expenses: zero, refunds: zero, cats: new Map() };
    if (tx.kind === 'INCOME') {
      bucket.income = toMoneyString(add(bucket.income, negate(categoryPosting.amount)));
    } else {
      bucket.expenses = toMoneyString(add(bucket.expenses, categoryPosting.amount));
      if (toDecimal(categoryPosting.amount).isNegative()) {
        bucket.refunds = toMoneyString(add(bucket.refunds, negate(categoryPosting.amount)));
      }
      addToCategory(bucket.cats, categoryPosting.categoryId!, categoryPosting.categoryName ?? '', categoryPosting.amount);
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
    addToCategory(byCategory, categoryPosting.categoryId!, categoryPosting.categoryName ?? '', value);
    const addToPerson = (owner: string | null, share: string) => byPerson.set(owner, toMoneyString(add(byPerson.get(owner) ?? '0', share)));
    const lines = payingLines(tx, ccy);
    if (countsAsExpense(counted)) {
      // The other lines of a transfer move capital, they do not pay the fee.
      // Everything leaving in the fee's currency leaves the account that paid it.
      addToPerson(lines.find((l) => toDecimal(l.amount).isNegative())?.accountOwnerId ?? null, value);
    } else if (lines.length <= 1) {
      addToPerson(accountPosting?.accountOwnerId ?? null, value);
    } else {
      // Mixed payment: split in proportion to what each account paid; the last
      // line takes the rounding remainder so the parts add up exactly.
      let remaining = toDecimal(value);
      lines.forEach((line, index) => {
        const share =
          index === lines.length - 1
            ? remaining
            : toDecimal(value).times(toDecimal(line.amount).negated()).dividedBy(toDecimal(categoryPosting.amount)).toDecimalPlaces(6);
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
      grossExpenses: toMoneyString(add(b.expenses, b.refunds)),
      net: toMoneyString(toDecimal(b.income).minus(b.expenses)),
      refunds: b.refunds,
      expensesByCategory: categoryList(b.cats),
    }));

  return {
    baseCurrency,
    byCurrency,
    unconverted: [...unconv.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, u]) => ({ currency, ...u })),
    income: toMoneyString(income),
    expenses: toMoneyString(expenses),
    grossExpenses: toMoneyString(expenses.plus(refunds)),
    net: toMoneyString(income.minus(expenses)),
    expensesByCategory: categoryList(byCategory),
    expensesByPerson: [...byPerson.entries()].map(([personId, total]) => ({
      personId,
      total,
    })),
    refunds: toMoneyString(refunds),
    dailyFlow,
    unconvertedCount,
  };
}
