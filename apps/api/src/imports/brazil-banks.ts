import { isBlankRecord, parseDate, rowProblem, toParsedRow, type ColumnMapping, type CsvRecord, type ParsedRow } from './csv-parser';
import type { LineNote } from './line-accounting';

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
  /** Physical line of the file holding the header row. */
  headerLineNumber: number;
  /** Why a line after (or before) the header did not become a row. */
  notes: Map<number, LineNote>;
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

/**
 * The BB balance labels, which are validation data and not movements. Only these
 * exact ones: "Saldo devedor - juros" is money that left the account.
 */
const BB_BALANCE_LABELS = new Set(['saldo', 'saldoanterior', 'saldododia', 'saldofinal', 'saldoatual']);
const compact = (value: string | undefined) => norm(value).replace(/ /g, '');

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

/** A row as read by a layout: the normalised cells, or the reason to refuse it. */
interface Movement {
  record: CsvRecord;
  date: string;
  description: string;
  amount: string;
  reference: string;
  refusal?: string;
}

interface Layout {
  records: CsvRecord[];
  header: CsvRecord;
  headers: string[];
}

function build(
  bank: BrazilBank,
  layout: Layout,
  movements: Movement[],
  notes: Map<number, LineNote>,
  events: BalanceEvent[],
): BrazilStatement {
  // A refused line leaves a hole in the sum, so there is nothing to compare.
  const refused = movements.some((m) => m.refusal) || [...notes.values()].some((n) => n.outcome === 'REFUSED' && n.reason !== TEXT_ONLY);
  const hasBalances = events.some((e) => e.kind === 'balance');
  return {
    bank,
    mapping: MAPPING,
    headers: [...HEADERS],
    headerLineNumber: layout.header.lineNumber,
    notes,
    currency: 'BRL',
    balanceWarnings: !refused
      ? checkBalances(events)
      : hasBalances
        ? ['A conferência de saldos não foi feita porque há linhas recusadas.']
        : [],
    rows: movements.map((m) => {
      const original = toParsedRow(layout.headers, m.record);
      return {
        lineNumber: m.record.lineNumber,
        raw: { Data: m.date, Descrição: m.description, Montante: m.amount, Referência: m.reference },
        // What is stored is the line as the bank wrote it, not this rebuilt table.
        source: { ...original.source!, headers: layout.headers },
        ...(m.refusal ? { refusal: m.refusal } : {}),
      };
    }),
  };
}

const TEXT_ONLY =
  'Linha sem data nem valor (continuação ou texto): não é um movimento e o texto não é acrescentado a nenhum.';
const ignored = (reason: string): LineNote => ({ outcome: 'IGNORED', reason });
const textOnly: LineNote = { outcome: 'REFUSED', reason: TEXT_ONLY };

const sameRow = (a: CsvRecord, b: CsvRecord) => a.cells.map(norm).join('|') === b.cells.map(norm).join('|');

/** Returns the parsed statement, or null when the layout is not recognised. */
export function detectBrazilStatement(records: CsvRecord[]): BrazilStatement | null {
  for (const header of records) {
    if (header.error) continue;
    const n = header.cells.map(norm);
    // Columns are read by position, so the unaccented names must be where expected.
    const bb = n[0] === 'data' && n[2] === 'detalhes' && n[4] === 'valor' && n.length >= 6;
    const bradesco =
      n[0] === 'data' &&
      // Tolerant of mojibake / replacement characters in accented headers.
      /^hist[\p{L}\p{N}]{0,3}rico$/u.test(n[1] ?? '') &&
      /^cr[\p{L}\p{N}]{0,3}dito/u.test(n[3] ?? '') &&
      /^d[\p{L}\p{N}]{0,3}bito/u.test(n[4] ?? '');
    if (!bb && !bradesco) continue;
    const layout = { records, header, headers: header.cells.map((c) => c.trim()) };
    return bb ? parseBancoDoBrasil(layout) : parseBradesco(layout);
  }
  return null;
}

const after = (layout: Layout) =>
  layout.records.filter((r) => r.lineNumber > layout.header.lineNumber && !isBlankRecord(r));

const DATE_FORMAT_REFUSAL = 'Data inválida: este extrato usa dd/mm/aaaa.';

function parseBancoDoBrasil(layout: Layout): BrazilStatement {
  const movements: Movement[] = [];
  const notes = new Map<number, LineNote>();
  const events: BalanceEvent[] = [];
  for (const record of after(layout)) {
    // Columns by position: the export arrives with mojibake in header names.
    const [date = '', label = '', details = '', doc = '', value = '', kind = ''] = record.cells.map((c) => c.trim());
    const problem = rowProblem(record, layout.headers.length);
    if (!problem && sameRow(record, layout.header)) {
      notes.set(record.lineNumber, ignored('Cabeçalho repetido.'));
      continue;
    }
    if (!problem && BB_BALANCE_LABELS.has(compact(label))) {
      // Opening/closing balances are validation data, never movements.
      const cents = brlToCents(value);
      if (cents !== null) events.push({ kind: 'balance', cents, line: record.lineNumber });
      notes.set(record.lineNumber, ignored('Linha de saldo do extrato; não é um movimento.'));
      continue;
    }
    if (!problem && !value && !isDate(date)) {
      notes.set(record.lineNumber, textOnly);
      continue;
    }
    let amount = value;
    // Some exports omit the sign; the type column then decides.
    if (amount && !/^[-+(]/.test(amount) && norm(kind).startsWith('sa')) amount = `-${amount}`;
    const cents = brlToCents(amount);
    const refusal =
      problem ??
      (!isDate(date)
        ? DATE_FORMAT_REFUSAL
        : compact(label).startsWith('saldo')
          ? 'Pode ser uma linha de saldo ou um movimento: não é importada.'
          : !value
            ? 'Linha com data e sem valor.'
            : cents === null
              ? 'Valor ilegível: este extrato usa vírgula decimal.'
              : undefined);
    if (!refusal) events.push({ kind: 'move', cents: cents! });
    const description = [label, details].filter(Boolean).join(' ');
    const reference = doc && doc !== '0' ? doc : '';
    movements.push({
      record,
      date,
      // The document is part of the description so repeated transfers with
      // equal amounts but different references do not collapse as duplicates.
      description: reference ? `${description} ${reference}` : description,
      amount,
      reference,
      ...(refusal ? { refusal } : {}),
    });
  }
  return build('BANCO_DO_BRASIL', layout, movements, notes, events);
}

/** "0,00" in the unused column is empty. */
const emptyCell = (value: string) => value === '' || brlToCents(value) === 0n;

function parseBradesco(layout: Layout): BrazilStatement {
  const movements: Movement[] = [];
  const notes = new Map<number, LineNote>();
  const events: BalanceEvent[] = [];
  let ended = false;
  for (const record of after(layout)) {
    const first = norm(record.cells[0]);
    const [date = '', history = '', doc = '', credit = '', debit = '', balance = ''] = record.cells.map((c) => c.trim());
    const movement = (refusal?: string, amount = ''): Movement => ({
      record,
      date,
      description: doc ? `${history} ${doc}` : history,
      amount,
      reference: doc,
      ...(refusal ? { refusal } : {}),
    });
    // Footer and the "periodic entries" section end the movements table.
    if (first.startsWith('os dados acima') || first.startsWith('lancamentos periodicos') || first === 'total') {
      ended = true;
      notes.set(record.lineNumber, ignored('Fim da tabela de movimentos (total ou rodapé).'));
      continue;
    }
    if (ended) {
      // What follows may be scheduled entries or real ones: shown, never guessed.
      if (/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(date) && (credit || debit)) {
        movements.push(
          movement('Depois do fim da tabela de movimentos (total ou outra secção): não é importada. Confirme no banco.'),
        );
      } else {
        notes.set(record.lineNumber, ignored('Rodapé ou secção depois da tabela de movimentos.'));
      }
      continue;
    }
    const problem = rowProblem(record, layout.headers.length);
    if (!problem && sameRow(record, layout.header)) {
      notes.set(record.lineNumber, ignored('Cabeçalho repetido.'));
      continue;
    }
    const hasValue = credit !== '' || debit !== '';
    // The balance column is the balance after this row (also on "SALDO
    // ANTERIOR" rows, which carry no amount and are never movements).
    const balanceCents = brlToCents(balance);
    if (!problem && !hasValue && compact(history).startsWith('saldo')) {
      if (balanceCents !== null) events.push({ kind: 'balance', cents: balanceCents, line: record.lineNumber });
      notes.set(record.lineNumber, ignored('Linha de saldo do extrato; não é um movimento.'));
      continue;
    }
    if (!problem && !hasValue && !isDate(date)) {
      notes.set(record.lineNumber, textOnly);
      continue;
    }
    const amount = !emptyCell(debit) ? `-${debit.replace(/^-/, '')}` : credit;
    const cents = brlToCents(amount);
    const refusal =
      problem ??
      (!isDate(date)
        ? DATE_FORMAT_REFUSAL
        : !emptyCell(debit) && !emptyCell(credit)
          ? 'A linha tem crédito e débito ao mesmo tempo.'
          : emptyCell(debit) && emptyCell(credit)
            ? 'Linha sem crédito nem débito.'
            : emptyCell(debit) && credit.startsWith('-')
              ? 'Valor negativo na coluna de crédito.'
              : cents === null
                ? 'Valor ilegível: este extrato usa vírgula decimal.'
                : undefined);
    if (!refusal) events.push({ kind: 'move', cents: cents! });
    movements.push(movement(refusal, amount));
    if (balanceCents !== null) events.push({ kind: 'balance', cents: balanceCents, line: record.lineNumber });
  }
  return build('BRADESCO', layout, movements, notes, events);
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
