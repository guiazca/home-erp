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
  /** Portuguese warnings from the running-balance check (empty when it holds). */
  balanceWarnings: string[];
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
  return compact.startsWith('saldo');
}

/** Scaled (2 decimals) integer from a BRL string, or null when not parseable. */
export function brlToCents(value: string | undefined): bigint | null {
  let v = (value ?? '').trim();
  if (!v) return null;
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  }
  // Trailing "D"/"C" (debit/credit) or trailing minus, as some exports write.
  const suffix = /\s*([DCdc-])$/.exec(v);
  if (suffix) {
    if (suffix[1] === 'D' || suffix[1] === 'd' || suffix[1] === '-') negative = !negative;
    v = v.slice(0, suffix.index);
  }
  v = v.replace(/^R\$\s*/, '');
  if (v.startsWith('-')) {
    negative = !negative;
    v = v.slice(1);
  } else if (v.startsWith('+')) v = v.slice(1);
  const m = /^(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(v.trim());
  if (!m) return null;
  const cents = BigInt(m[1]!.replace(/\./g, '') + (m[2] ?? '').padEnd(2, '0'));
  return negative ? -cents : cents;
}

function formatCents(value: bigint): string {
  const abs = value < 0n ? -value : value;
  const units = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${value < 0n ? '-' : ''}${units},${(abs % 100n).toString().padStart(2, '0')}`;
}

export type BalanceEvent =
  | { kind: 'move'; cents: bigint }
  | { kind: 'balance'; cents: bigint; line: number };

/**
 * Walks movements and balance checkpoints in file order (oldest first). The
 * first balance anchors the running total; every later balance must equal it.
 * With fewer than two balances there is nothing to compare, so no warning.
 * Never alters data.
 */
export function checkBalances(events: BalanceEvent[]): string[] {
  let running: bigint | null = null;
  let checkpoints = 0;
  const mismatches: string[] = [];
  for (const ev of events) {
    if (ev.kind === 'move') {
      if (running !== null) running += ev.cents;
      continue;
    }
    if (running !== null) {
      checkpoints++;
      if (running !== ev.cents) {
        mismatches.push(
          `linha ${ev.line}: saldo do extrato ${formatCents(ev.cents)}, soma dos movimentos ${formatCents(running)} (diferença ${formatCents(ev.cents - running)})`,
        );
      }
    }
    running = ev.cents;
  }
  if (checkpoints === 0 || mismatches.length === 0) return [];
  return [
    `Os saldos do extrato não batem com os movimentos (${mismatches.length} de ${checkpoints} conferências falharam; primeira: ${mismatches[0]}). Verifique se o ficheiro está completo e por ordem cronológica.`,
  ];
}

function build(
  bank: BrazilBank,
  rows: Array<{ line: number; date: string; description: string; amount: string; reference: string }>,
  balanceWarnings: string[],
): BrazilStatement {
  return {
    bank,
    mapping: MAPPING,
    headers: [...HEADERS],
    currency: 'BRL',
    balanceWarnings,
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
      // Tolerant of mojibake / replacement characters in accented headers.
      /^hist[\p{L}\p{N}]{0,3}rico$/u.test(n[1] ?? '') &&
      n.some((c) => /^cr[\p{L}\p{N}]{0,3}dito/u.test(c)) &&
      n.some((c) => /^d[\p{L}\p{N}]{0,3}bito/u.test(c))
    );
  });
  if (bradesco >= 0) return parseBradesco(cells, bradesco);
  return null;
}

function parseBancoDoBrasil(cells: string[][], headerIdx: number): BrazilStatement {
  const out = [];
  const events: BalanceEvent[] = [];
  let conclusive = true;
  for (let i = headerIdx + 1; i < cells.length; i++) {
    const row = cells[i]!;
    // Columns by position: the export arrives with mojibake in header names.
    const [date = '', label = '', details = '', doc = '', value = '', kind = ''] = row.map((c) => c.trim());
    if (isBalanceLine(label)) {
      // Opening/closing balances are validation data, never movements.
      const cents = brlToCents(value);
      if (cents !== null) events.push({ kind: 'balance', cents, line: i + 1 });
      continue;
    }
    if (!isDate(date)) continue;
    let amount = value;
    // Some exports omit the sign; the type column then decides.
    if (amount && !/^[-+(]/.test(amount) && norm(kind).startsWith('sa')) amount = `-${amount}`;
    const cents = brlToCents(amount);
    if (cents === null) conclusive = false;
    else events.push({ kind: 'move', cents });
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
  return build('BANCO_DO_BRASIL', out, conclusive ? checkBalances(events) : []);
}

function parseBradesco(cells: string[][], headerIdx: number): BrazilStatement {
  const out = [];
  const events: BalanceEvent[] = [];
  let conclusive = true;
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
    const [date = '', history = '', doc = '', credit = '', debit = '', balance = ''] = row.map((c) =>
      c.trim(),
    );
    if (!isDate(date)) continue; // continuation lines, blank separators
    const amount = debit ? `-${debit.replace(/^-/, '')}` : credit;
    if (amount) {
      const cents = brlToCents(amount);
      if (cents === null) conclusive = false;
      else events.push({ kind: 'move', cents });
      out.push({
        line: i + 1,
        date,
        description: doc ? `${history} ${doc}` : history,
        amount,
        reference: doc,
      });
    }
    // The balance column is the balance after this row (also on "SALDO
    // ANTERIOR" rows, which carry no amount and are never movements).
    const cents = brlToCents(balance);
    if (cents !== null) events.push({ kind: 'balance', cents, line: i + 1 });
  }
  return build('BRADESCO', out, conclusive ? checkBalances(events) : []);
}

/** Portuguese warning when the statement currency differs from the account's. */
export function brazilWarnings(statement: BrazilStatement, accountCurrency: string): string[] {
  return [
    ...(accountCurrency.toUpperCase() === statement.currency
      ? []
      : [
          `Extrato em ${statement.currency}, mas a conta está em ${accountCurrency}. BRL e EUR nunca são somados diretamente.`,
        ]),
    ...statement.balanceWarnings,
  ];
}

export const BRAZIL_BANK_LABEL: Record<BrazilBank, string> = {
  BANCO_DO_BRASIL: 'Banco do Brasil',
  BRADESCO: 'Bradesco',
};
