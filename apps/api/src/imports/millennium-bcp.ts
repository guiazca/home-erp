import type { ColumnMapping } from './csv-parser';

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
  /** Cells from the header row onwards. */
  cells: string[][];
  /** 1-based position of the header row among the non-blank rows. */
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

/**
 * Finds the header row of a Millennium BCP export and splits off the metadata
 * block. Returns null when the file has no such header, so callers can fall
 * back to treating the first row as the header.
 */
export function locateMillenniumTable(cells: string[][]): StatementTable | null {
  const index = cells.findIndex((row) => {
    const normalized = row.map(normalizeCell);
    return normalized.includes('data lancamento') && normalized.includes('montante');
  });
  if (index < 0) return null;

  const metadata: Record<string, string> = {};
  for (const row of cells.slice(0, index)) {
    const label = (row[0] ?? '').trim().replace(/:$/, '');
    if (label) metadata[label] = (row[1] ?? '').trim();
  }

  return { cells: cells.slice(index), headerLineNumber: index + 1, metadata };
}
