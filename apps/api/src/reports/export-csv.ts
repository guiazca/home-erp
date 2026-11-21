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
