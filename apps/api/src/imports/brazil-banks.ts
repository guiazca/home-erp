import { parseDate, type ColumnMapping, type ParsedRow } from './csv-parser';

/**
 * Statement layouts of Banco do Brasil and Bradesco (CSV exports).
 *
 * Both use dd/mm/yyyy dates and BRL amounts with "." thousands and "," decimals.
 * The detector rebuilds a clean table (header + movement rows only) so the
 * generic normalizer can run unchanged; amounts stay strings, never numbers.
 */

export type BrazilBank = 'BANCO_DO_BRASIL' | 'BRADESCO';

export interface BrazilStatement {
  bank: BrazilBank;
  mapping: ColumnMapping;
  headers: string[];
  rows: ParsedRow[];
  currency: 'BRL';
}

const HEADERS = ['Data', 'Descrição', 'Montante', 'Referência'] as const;

const MAPPING: ColumnMapping = {
  date: 'Data',
  description: 'Descrição',
  amount: 'Montante',
  reference: 'Referência',
  dateFormat: 'DMY',
  decimalSeparator: ',',
};

function norm(value: string | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim()
    .toLowerCase();
}

const DATE_CELL = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
const isDate = (v: string | undefined) =>
  DATE_CELL.test((v ?? '').trim()) && parseDate(v!, 'DMY') !== null;

/** BB balance lines, which are validation data and not movements. */
function isBalanceLine(text: string): boolean {
  const compact = norm(text).replace(/ /g, '');
  return compact === 'saldoanterior' || compact === 'saldododia' || compact === 'saldo';
}

function build(
  bank: BrazilBank,
  rows: Array<{ line: number; date: string; description: string; amount: string; reference: string }>,
): BrazilStatement {
  return {
    bank,
    mapping: MAPPING,
    headers: [...HEADERS],
    currency: 'BRL',
    rows: rows.map((r) => ({
      lineNumber: r.line,
      raw: {
        Data: r.date,
        Descrição: r.description,
        Montante: r.amount,
        Referência: r.reference,
      },
    })),
  };
}

/** Returns the parsed statement, or null when the layout is not recognised. */
export function detectBrazilStatement(cells: string[][]): BrazilStatement | null {
  const bb = cells.findIndex((row) => {
    const n = row.map(norm);
    return n[0] === 'data' && n.includes('detalhes') && n.includes('valor') && row.length >= 6;
  });
  if (bb >= 0) return parseBancoDoBrasil(cells, bb);

  const bradesco = cells.findIndex((row) => {
    const n = row.map(norm);
    return (
      n[0] === 'data' &&
      n[1] === 'historico' &&
      n.some((c) => c.startsWith('credito')) &&
      n.some((c) => c.startsWith('debito'))
    );
  });
  if (bradesco >= 0) return parseBradesco(cells, bradesco);
  return null;
}

function parseBancoDoBrasil(cells: string[][], headerIdx: number): BrazilStatement {
  const out = [];
  for (let i = headerIdx + 1; i < cells.length; i++) {
    const row = cells[i]!;
    // Columns by position: the export arrives with mojibake in header names.
    const [date = '', label = '', details = '', doc = '', value = '', kind = ''] = row.map((c) => c.trim());
    if (!isDate(date) || isBalanceLine(label)) continue;
    let amount = value;
    // Some exports omit the sign; the type column then decides.
    if (amount && !/^[-+(]/.test(amount) && norm(kind).startsWith('sa')) amount = `-${amount}`;
    const description = [label, details].filter(Boolean).join(' ');
    const reference = doc && doc !== '0' ? doc : '';
    out.push({
      line: i + 1,
      date,
      // The document is part of the description so repeated transfers with
      // equal amounts but different references do not collapse as duplicates.
      description: reference ? `${description} ${reference}` : description,
      amount,
      reference,
    });
  }
  return build('BANCO_DO_BRASIL', out);
}

function parseBradesco(cells: string[][], headerIdx: number): BrazilStatement {
  const out = [];
  for (let i = headerIdx + 1; i < cells.length; i++) {
    const row = cells[i]!;
    const first = norm(row[0]);
    // Footer and the "periodic entries" section end the movements table.
    if (
      first.startsWith('os dados acima') ||
      first.startsWith('lancamentos periodicos') ||
      first === 'total'
    ) {
      break;
    }
    const [date = '', history = '', doc = '', credit = '', debit = ''] = row.map((c) => c.trim());
    if (!isDate(date)) continue; // e.g. "Saldo anterior" without date
    const amount = debit ? `-${debit.replace(/^-/, '')}` : credit;
    if (!amount) continue;
    out.push({
      line: i + 1,
      date,
      description: doc ? `${history} ${doc}` : history,
      amount,
      reference: doc,
    });
  }
  return build('BRADESCO', out);
}

/** Portuguese warning when the statement currency differs from the account's. */
export function brazilWarnings(statement: BrazilStatement, accountCurrency: string): string[] {
  return accountCurrency.toUpperCase() === statement.currency
    ? []
    : [
        `Extrato em ${statement.currency}, mas a conta está em ${accountCurrency}. BRL e EUR nunca são somados diretamente.`,
      ];
}
