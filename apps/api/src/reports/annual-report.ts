import { add, toDecimal, toMoneyString } from '../shared/money';
import { buildConsolidatedReport, type ReportTransaction } from './consolidated-report';

export interface AnnualMonth {
  /** 1-12 */
  month: number;
  income: string;
  expenses: string;
  net: string;
  /** Running net from January up to and including this month. */
  cumulativeNet: string;
}

export interface AnnualReport {
  baseCurrency: string;
  year: number;
  months: AnnualMonth[];
  income: string;
  expenses: string;
  net: string;
  expensesByCategory: { categoryId: string; name: string; total: string }[];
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
    return { month, income: r.income, expenses: r.expenses, net: r.net, cumulativeNet: toMoneyString(running) };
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
  const hasPrevious = prevTotal.income !== '0.000000' || prevTotal.expenses !== '0.000000';
  return {
    baseCurrency,
    year,
    months: monthsOf(inYear, year, baseCurrency),
    income: total.income,
    expenses: total.expenses,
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
