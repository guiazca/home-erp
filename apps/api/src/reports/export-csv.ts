export interface ExportRow {
  date: string;
  kind: string;
  status: string;
  description: string;
  account: string;
  category: string;
  /** Original amount as a decimal string; never a JS number. */
  amount: string;
  currency: string;
}

export const EXPORT_COLUMNS = ['date', 'kind', 'status', 'description', 'account', 'category', 'amount', 'currency'] as const;

/**
 * Neutralises spreadsheet formula injection: a cell that starts with a formula
 * trigger is prefixed with an apostrophe. Plain negative decimals are kept as is.
 */
function safeCell(value: string, isAmount: boolean): string {
  if (isAmount && /^-?\d+(\.\d+)?$/.test(value)) return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function escapeCsv(value: string): string {
  return /[",;\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Builds an RFC 4180 style CSV (comma separated, CRLF) with a header row. */
export function buildTransactionsCsv(rows: ExportRow[]): string {
  const lines = [EXPORT_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(EXPORT_COLUMNS.map((c) => escapeCsv(safeCell(row[c], c === 'amount'))).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export const ANNUAL_EXPORT_COLUMNS = ['section', 'period', 'currency', 'income', 'expenses', 'net', 'cumulative_net'] as const;

const AMOUNT_COLUMNS = new Set<string>(['income', 'expenses', 'net', 'cumulative_net']);

/**
 * CSV of the yearly consolidated report (base currency figures only, as
 * computed by the report): one `month` row per month and one `category` row
 * per expense category. Amounts stay exact strings.
 */
export function buildAnnualCsv(report: {
  year: number;
  baseCurrency: string;
  months: { month: number; income: string; expenses: string; net: string; cumulativeNet: string }[];
  expensesByCategory: { name: string; total: string }[];
}): string {
  const lines: string[] = [ANNUAL_EXPORT_COLUMNS.join(',')];
  const push = (cells: Record<(typeof ANNUAL_EXPORT_COLUMNS)[number], string>) =>
    lines.push(ANNUAL_EXPORT_COLUMNS.map((c) => escapeCsv(safeCell(cells[c], AMOUNT_COLUMNS.has(c)))).join(','));
  for (const m of report.months) {
    push({
      section: 'month',
      period: `${report.year}-${String(m.month).padStart(2, '0')}`,
      currency: report.baseCurrency,
      income: m.income,
      expenses: m.expenses,
      net: m.net,
      cumulative_net: m.cumulativeNet,
    });
  }
  for (const c of report.expensesByCategory) {
    push({
      section: 'category',
      period: c.name,
      currency: report.baseCurrency,
      income: '',
      expenses: c.total,
      net: '',
      cumulative_net: '',
    });
  }
  return lines.join('\r\n') + '\r\n';
}
