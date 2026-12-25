import { add, toMoneyString } from '../../../shared/money';
import { transferLegs } from '../../../shared/transfer-legs';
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

/**
 * "Simple" export: ONE row per transaction. Transfers and card payments show the
 * source in `account`/`amount`/`currency` and the destination in `to_*`, so an
 * amount is never summed across currencies and a transfer is not split in two.
 */
export interface SimpleExportRow {
  date: string;
  kind: string;
  status: string;
  description: string;
  account: string;
  category: string;
  amount: string;
  currency: string;
  to_account: string;
  to_amount: string;
  to_currency: string;
  fee_amount: string;
  fee_category: string;
}

export const SIMPLE_EXPORT_COLUMNS = [
  'date',
  'kind',
  'status',
  'description',
  'account',
  'category',
  'amount',
  'currency',
  'to_account',
  'to_amount',
  'to_currency',
  'fee_amount',
  'fee_category',
] as const;

export function buildSimpleTransactionsCsv(rows: SimpleExportRow[]): string {
  const lines = [SIMPLE_EXPORT_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(
      SIMPLE_EXPORT_COLUMNS.map((c) => escapeCsv(safeCell(row[c], c === 'amount' || c === 'to_amount' || c === 'fee_amount'))).join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

/** Collapses the postings of one transaction into a single simple row. */
export function toSimpleRow(t: {
  date: Date;
  kind: string;
  status: string;
  description: string;
  postings: {
    amount: { toString(): string };
    currency: string;
    account: { id: string; name: string; currency: string } | null;
    category: { name: string } | null;
  }[];
}): SimpleExportRow {
  const accountPostings = t.postings.filter((p) => p.account);
  const isNegative = (p: { amount: { toString(): string } }) => p.amount.toString().startsWith('-');
  const legs = t.kind === 'TRANSFER' ? transferLegs(t.postings) : undefined;
  const source = legs ? legs.sent : (accountPostings.find(isNegative) ?? accountPostings[0]);
  const target = legs ? legs.received : accountPostings.length > 1 ? accountPostings.find((p) => p !== source) : undefined;
  // The category of a transfer is its fee's: reported apart, with its amount (D15).
  const fee = legs?.fee;
  const categoryPosting = t.kind === 'TRANSFER' ? undefined : t.postings.find((p) => p.category);
  // A mixed payment is ONE expense paid by two accounts, not a transfer.
  if (t.kind === 'EXPENSE' && target) {
    return {
      date: t.date.toISOString().slice(0, 10),
      kind: t.kind,
      status: t.status,
      description: t.description,
      account: accountPostings.map((p) => p.account!.name).join(' + '),
      category: categoryPosting?.category?.name ?? '',
      amount: toMoneyString(add(...accountPostings.map((p) => p.amount.toString()))),
      currency: source?.currency ?? '',
      to_account: '',
      to_amount: '',
      to_currency: '',
      fee_amount: '',
      fee_category: '',
    };
  }
  return {
    date: t.date.toISOString().slice(0, 10),
    kind: t.kind,
    status: t.status,
    description: t.description,
    account: source?.account?.name ?? '',
    category: categoryPosting?.category?.name ?? '',
    // Every amount in one format, whatever the database returned (senior review, 01b FIN-35).
    amount: source ? toMoneyString(source.amount.toString()) : '',
    currency: source?.currency ?? '',
    to_account: target?.account?.name ?? '',
    to_amount: target ? toMoneyString(target.amount.toString()) : '',
    to_currency: target?.currency ?? '',
    fee_amount: fee ? toMoneyString(fee.amount.toString()) : '',
    fee_category: fee?.category?.name ?? '',
  };
}

// `expenses` is net (gross − refunds). New columns go at the end.
export const ANNUAL_EXPORT_COLUMNS = [
  'section',
  'period',
  'currency',
  'income',
  'expenses',
  'net',
  'cumulative_net',
  'gross_expenses',
  'refunds',
] as const;

const AMOUNT_COLUMNS = new Set<string>(['income', 'expenses', 'net', 'cumulative_net', 'gross_expenses', 'refunds']);

/**
 * CSV of the yearly consolidated report: one `month` row per month and one
 * `category` row per expense category in the base currency, then the figures in
 * each original currency and what could not be converted. Amounts stay exact strings.
 */
export function buildAnnualCsv(report: {
  year: number;
  baseCurrency: string;
  months: { month: number; income: string; expenses: string; grossExpenses: string; refunds: string; net: string; cumulativeNet: string }[];
  expensesByCategory: { name: string; total: string; gross: string; refunds: string }[];
  byCurrency?: {
    currency: string;
    months: { month: number; income: string; expenses: string; grossExpenses: string; refunds: string; net: string }[];
  }[];
  unconverted?: { currency: string; income: string; expenses: string }[];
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
      gross_expenses: m.grossExpenses,
      refunds: m.refunds,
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
      gross_expenses: c.gross,
      refunds: c.refunds,
    });
  }
  // The rows above hold only what could be converted. Appended so nothing is lost:
  // every month in its own currency, and what is missing from the base figures.
  for (const c of report.byCurrency ?? []) {
    for (const m of c.months) {
      push({
        section: 'currency_month',
        period: `${report.year}-${String(m.month).padStart(2, '0')}`,
        currency: c.currency,
        income: m.income,
        expenses: m.expenses,
        net: m.net,
        cumulative_net: '',
        gross_expenses: m.grossExpenses,
        refunds: m.refunds,
      });
    }
  }
  for (const u of report.unconverted ?? []) {
    push({
      section: 'unconverted',
      period: String(report.year),
      currency: u.currency,
      income: u.income,
      expenses: u.expenses,
      net: '',
      cumulative_net: '',
      gross_expenses: '',
      refunds: '',
    });
  }
  return lines.join('\r\n') + '\r\n';
}
