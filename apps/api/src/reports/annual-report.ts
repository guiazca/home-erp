import { add, toDecimal, toMoneyString } from '../shared/money';
import { buildConsolidatedReport, type CategoryTotal, type ReportTransaction } from './consolidated-report';

export interface AnnualMonth {
  /** 1-12 */
  month: number;
  income: string;
  /** Net: gross minus refunds. */
  expenses: string;
  grossExpenses: string;
  refunds: string;
  net: string;
  /** Running net from January up to and including this month. */
  cumulativeNet: string;
}

/** Yearly totals in ONE original currency. Currencies are never added together. */
export interface CurrencyAnnual {
  currency: string;
  income: string;
  expenses: string;
  grossExpenses: string;
  refunds: string;
  net: string;
  months: { month: number; income: string; expenses: string; grossExpenses: string; refunds: string; net: string }[];
  expensesByCategory: CategoryTotal[];
  /** Same figures for the previous year, or null when this currency had no movements then. */
  previousYear: { income: string; expenses: string; net: string } | null;
}

export interface AnnualReport {
  baseCurrency: string;
  /** Per original currency, always complete whatever the exchange rates. */
  byCurrency: CurrencyAnnual[];
  /** Original-currency totals of movements without a base-currency value. */
  unconverted: { currency: string; income: string; expenses: string }[];
  year: number;
  months: AnnualMonth[];
  income: string;
  expenses: string;
  grossExpenses: string;
  refunds: string;
  net: string;
  expensesByCategory: CategoryTotal[];
  /** Same figures for the previous year, or null when it has no counted movements. */
  previousYear: { income: string; expenses: string; net: string; months: AnnualMonth[] } | null;
  unconvertedCount: number;
}

function monthsOf(transactions: ReportTransaction[], year: number, baseCurrency: string): AnnualMonth[] {
  let running = toDecimal('0');
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const inMonth = transactions.filter(
      (t) => t.date && t.date.getUTCFullYear() === year && t.date.getUTCMonth() === i,
    );
    const r = buildConsolidatedReport(inMonth, baseCurrency);
    running = add(running, r.net);
    return {
      month,
      income: r.income,
      expenses: r.expenses,
      grossExpenses: r.grossExpenses,
      refunds: r.refunds,
      net: r.net,
      cumulativeNet: toMoneyString(running),
    };
  });
}

function byCurrencyOf(
  inYear: ReportTransaction[],
  previous: ReportTransaction[],
  year: number,
  baseCurrency: string,
): CurrencyAnnual[] {
  const total = buildConsolidatedReport(inYear, baseCurrency);
  const prevTotal = buildConsolidatedReport(previous, baseCurrency);
  const months = Array.from({ length: 12 }, (_, i) =>
    buildConsolidatedReport(
      inYear.filter((t) => t.date && t.date.getUTCFullYear() === year && t.date.getUTCMonth() === i),
      baseCurrency,
    ),
  );
  const currencies = new Set([...total.byCurrency, ...prevTotal.byCurrency].map((c) => c.currency));
  return [...currencies].sort().map((currency) => {
    const cur = total.byCurrency.find((c) => c.currency === currency);
    const prev = prevTotal.byCurrency.find((c) => c.currency === currency);
    return {
      currency,
      income: cur?.income ?? toMoneyString('0'),
      expenses: cur?.expenses ?? toMoneyString('0'),
      grossExpenses: cur?.grossExpenses ?? toMoneyString('0'),
      refunds: cur?.refunds ?? toMoneyString('0'),
      net: cur?.net ?? toMoneyString('0'),
      months: months.map((m, i) => {
        const c = m.byCurrency.find((x) => x.currency === currency);
        return {
          month: i + 1,
          income: c?.income ?? toMoneyString('0'),
          expenses: c?.expenses ?? toMoneyString('0'),
          grossExpenses: c?.grossExpenses ?? toMoneyString('0'),
          refunds: c?.refunds ?? toMoneyString('0'),
          net: c?.net ?? toMoneyString('0'),
        };
      }),
      expensesByCategory: cur?.expensesByCategory ?? [],
      previousYear: prev ? { income: prev.income, expenses: prev.expenses, net: prev.net } : null,
    };
  });
}

/**
 * Pure yearly aggregation built on the monthly report, so annual totals always
 * equal the sum of the months and use the same no-double-counting rules.
 * `transactions` may include the previous year (used for the comparison).
 */
export function buildAnnualReport(
  transactions: ReportTransaction[],
  year: number,
  baseCurrency: string,
): AnnualReport {
  const inYear = transactions.filter((t) => t.date?.getUTCFullYear() === year);
  const total = buildConsolidatedReport(inYear, baseCurrency);
  const previous = transactions.filter((t) => t.date?.getUTCFullYear() === year - 1);
  const prevTotal = buildConsolidatedReport(previous, baseCurrency);
  // Gross too: a year whose expenses were fully refunded still had movements.
  const hasPrevious = prevTotal.income !== '0.000000' || prevTotal.grossExpenses !== '0.000000' || prevTotal.refunds !== '0.000000';
  return {
    baseCurrency,
    byCurrency: byCurrencyOf(inYear, previous, year, baseCurrency),
    unconverted: total.unconverted,
    year,
    months: monthsOf(inYear, year, baseCurrency),
    income: total.income,
    expenses: total.expenses,
    grossExpenses: total.grossExpenses,
    refunds: total.refunds,
    net: total.net,
    expensesByCategory: total.expensesByCategory,
    previousYear: hasPrevious
      ? {
          income: prevTotal.income,
          expenses: prevTotal.expenses,
          net: prevTotal.net,
          months: monthsOf(previous, year - 1, baseCurrency),
        }
      : null,
    unconvertedCount: total.unconvertedCount,
  };
}
