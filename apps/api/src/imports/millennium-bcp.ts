import { currencyCode, isBlankRecord, type ColumnMapping, type CsvRecord } from './csv-parser';

/**
 * Millennium BCP statement export (CSV, `;` separated).
 *
 * The file starts with a block of `Label:;value` metadata lines before the
 * movements table, whose header row contains "Data lançamento" and "Montante".
 * Dates are dd-mm-yyyy and amounts use a dot decimal with a leading minus for
 * debits.
 */
export const MILLENNIUM_BCP_MAPPING: ColumnMapping = {
  date: 'Data lançamento',
  description: 'Descrição',
  amount: 'Montante',
  dateFormat: 'DMY',
  decimalSeparator: '.',
};

export interface StatementTable {
  /** Records from the header row onwards. */
  records: CsvRecord[];
  /** Cells of the non-blank records from the header row onwards. */
  cells: string[][];
  /** Physical line of the file holding the header row. */
  headerLineNumber: number;
  /** Key/value pairs found above the table. */
  metadata: Record<string, string>;
}

function normalizeCell(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

/** The currency the metadata block declares, or null when it says nothing. */
export function statementCurrency(table: StatementTable): string | null {
  const entry = Object.entries(table.metadata).find(([label]) => normalizeCell(label) === 'moeda');
  return entry?.[1] ? currencyCode(entry[1]) : null;
}

/**
 * Finds the header row of a Millennium BCP export and splits off the metadata
 * block. Returns null when the file has no such header, so callers can fall
 * back to treating the first row as the header.
 */
export function locateMillenniumTable(records: CsvRecord[]): StatementTable | null {
  const index = records.findIndex((record) => {
    const normalized = record.cells.map(normalizeCell);
    return normalized.includes('data lancamento') && normalized.includes('montante');
  });
  if (index < 0) return null;

  const metadata: Record<string, string> = {};
  for (const { cells: row } of records.slice(0, index)) {
    const label = (row[0] ?? '').trim().replace(/:$/, '');
    if (label) metadata[label] = (row[1] ?? '').trim();
  }

  const table = records.slice(index);
  return {
    records: table,
    cells: table.filter((r) => !isBlankRecord(r)).map((r) => r.cells),
    headerLineNumber: records[index]!.lineNumber,
    metadata,
  };
}

const SCALE = 6;

/** Parses a plain decimal string ("-3.29") into a scaled bigint, or null. */
function toScaled(value: string | undefined): bigint | null {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec((value ?? '').trim());
  if (!match) return null;
  const fraction = (match[3] ?? '').padEnd(SCALE, '0').slice(0, SCALE);
  const scaled = BigInt(match[2]! + fraction);
  return match[1] === '-' ? -scaled : scaled;
}

/**
 * Sanity checks on a parsed statement. Returns human-readable warnings
 * (Portuguese, shown to the user); an empty list means nothing suspicious.
 * Never throws and never alters the data.
 */
export function checkStatement(
  table: StatementTable,
  accountCurrency: string,
): string[] {
  const warnings: string[] = [];

  const currency = (table.metadata['Moeda'] ?? '').toUpperCase();
  if (currency && currency !== accountCurrency.toUpperCase()) {
    warnings.push(
      `A moeda do extrato (${currency}) difere da moeda da conta (${accountCurrency}).`,
    );
  }

  const header = table.cells[0]!.map(normalizeCell);
  const amountIdx = header.indexOf('montante');
  const balanceIdx = header.indexOf('saldo');
  if (amountIdx < 0 || balanceIdx < 0) return warnings;

  const amounts: bigint[] = [];
  const balances: bigint[] = [];
  for (const row of table.cells.slice(1)) {
    const amount = toScaled(row[amountIdx]);
    const balance = toScaled(row[balanceIdx]);
    if (amount === null || balance === null) return warnings;
    amounts.push(amount);
    balances.push(balance);
  }
  if (amounts.length < 2) return warnings;

  const last = amounts.length - 1;
  const sum = (from: number, to: number) =>
    amounts.slice(from, to).reduce((acc, v) => acc + v, 0n);
  // Oldest-first: balance moves by every movement after the first row.
  const ascending = balances[last]! - balances[0]! === sum(1, last + 1);
  // Newest-first: balance moves by every movement except the last row.
  const descending = balances[0]! - balances[last]! === sum(0, last);
  if (!ascending && !descending) {
    warnings.push(
      'A soma dos movimentos não bate com a variação do saldo do extrato; verifique se o ficheiro está completo.',
    );
  }
  return warnings;
}
