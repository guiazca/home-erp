import { assertColumnLimit, isBlankRecord, parseDate, readAmount, rowProblem, toParsedRow, type ColumnMapping, type CsvRecord, type ParsedRow } from './csv-parser';
import type { LineNote } from './line-accounting';
import { moneyText } from '../shared/money';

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

export interface BrlValue {
  cents: bigint;
  /** Signed value with "," decimals, ready for the generic normaliser. */
  text: string;
  sign: '+' | '-' | null;
  /** Trailing "D" (debit) or "C" (credit), as some exports write. */
  marker: 'D' | 'C' | null;
}

/**
 * Reads a BRL cell, or null. Movements and balances go through this one
 * function, so a sign can never be applied once here and twice there. "-60,00 D"
 * says debit twice and is -60; "-60,00 C" contradicts itself and is refused.
 */
export function readBrl(value: string | undefined): BrlValue | null {
  const suffix = /(?<=[\d)])\s*([DC])$/i.exec((value ?? '').trim());
  const body = suffix ? (value ?? '').trim().slice(0, suffix.index) : (value ?? '');
  const read = readAmount(body, ',');
  if (!read || (read.currency !== null && read.currency !== 'R$' && read.currency !== 'BRL')) return null;
  const marker = suffix ? (suffix[1]!.toUpperCase() as 'D' | 'C') : null;
  if ((marker === 'C' && read.sign === '-') || (marker === 'D' && read.sign === '+')) return null;
  const [units, decimals = ''] = read.amount.replace('-', '').split('.') as [string, string?];
  if (decimals.length > 2) return null;
  const negative = read.sign === '-' || marker === 'D';
  const cents = BigInt(units + decimals.padEnd(2, '0'));
  return {
    cents: negative ? -cents : cents,
    text: `${negative ? '-' : ''}${units}${decimals ? `,${decimals}` : ''}`,
    sign: read.sign,
    marker,
  };
}

/** Scaled (2 decimals) integer from a BRL string, or null when not parseable. */
export function brlToCents(value: string | undefined): bigint | null {
  return readBrl(value)?.cents ?? null;
}

/** BRL amount for the person: decimal comma, grouped thousands, BRL decimals (see moneyText). */
function formatCents(value: bigint): string {
  const abs = value < 0n ? -value : value;
  const decimal = `${value < 0n ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
  return moneyText(decimal, 'BRL');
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
  issue?: 'has_data_after_total',
): BrazilStatement {
  // A refused line leaves a hole in the sum, so there is nothing to compare.
  // But data after Total is a special case: it's not a data error, it's a boundary violation.
  const refusedForNormalReasons = movements.some((m) => m.refusal && !m.refusal.includes('Total')) ||
    [...notes.values()].some((n) => n.outcome === 'REFUSED' && n.reason !== TEXT_ONLY && !n.reason.includes('Total'));
  const hasBalances = events.some((e) => e.kind === 'balance');
  const warnings: string[] = [];
  if (issue === 'has_data_after_total') {
    warnings.push('O ficheiro tem movimentos depois do fim da tabela (Total ou Rodapé), que não foram importados. Confirme com o banco se estas linhas são reais.');
  }
  if (!refusedForNormalReasons) {
    warnings.push(...checkBalances(events));
  } else if (hasBalances) {
    warnings.push('A conferência de saldos não foi feita porque há linhas recusadas.');
  }
  return {
    bank,
    mapping: MAPPING,
    headers: [...HEADERS],
    headerLineNumber: layout.header.lineNumber,
    notes,
    currency: 'BRL',
    balanceWarnings: warnings,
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
    // Before any row is read: each one is compared with the whole header.
    assertColumnLimit(header.cells);
    const layout = { records, header, headers: header.cells.map((c) => c.trim()) };
    return bb ? parseBancoDoBrasil(layout) : parseBradesco(layout);
  }
  return null;
}

const after = (layout: Layout) =>
  layout.records.filter((r) => r.lineNumber > layout.header.lineNumber && !isBlankRecord(r));

const DATE_FORMAT_REFUSAL = 'Data inválida: este extrato usa dd/mm/aaaa.';

const UNREADABLE = 'Valor ilegível ou contraditório: este extrato usa vírgula decimal.';

/**
 * The signed value of a BB line. The sign or the D/C suffix say the direction;
 * some exports omit both and the type column decides. Contradictions, and an
 * unsigned value under a type that is neither "Entrada" nor "Saída", give null.
 */
function bbValue(read: BrlValue | null, kind: string): { cents: bigint; text: string } | null {
  if (!read) return null;
  const type = norm(kind);
  const out = type.startsWith('sa');
  const into = type.startsWith('ent');
  const explicit = read.sign !== null || read.marker !== null;
  if (out && (read.sign === '+' || read.marker === 'C')) return null;
  if (into && read.cents < 0n) return null;
  if (!explicit && type !== '' && !out && !into) return null;
  if (out && !explicit) return { cents: -read.cents, text: `-${read.text}` };
  return read;
}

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
    const read = readBrl(value);
    const signed = bbValue(read, kind);
    const refusal =
      problem ??
      (!isDate(date)
        ? DATE_FORMAT_REFUSAL
        : compact(label).startsWith('saldo')
          ? 'Pode ser uma linha de saldo ou um movimento: não é importada.'
          : !value
            ? 'Linha com data e sem valor.'
            : !read
              ? UNREADABLE
              : !signed
                ? 'O sinal do valor, o sufixo D/C e o tipo de lançamento contradizem-se ou não dizem se é entrada ou saída.'
                : undefined);
    if (!refusal) events.push({ kind: 'move', cents: signed!.cents });
    const description = [label, details].filter(Boolean).join(' ');
    const reference = doc && doc !== '0' ? doc : '';
    movements.push({
      record,
      date,
      // The document is part of the description so repeated transfers with
      // equal amounts but different references do not collapse as duplicates.
      description: reference ? `${description} ${reference}` : description,
      amount: signed?.text ?? '',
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
  let hasDataAfterTotal = false;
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
        hasDataAfterTotal = true;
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
    // The column says the direction; a sign or suffix saying otherwise is refused.
    const read = readBrl(emptyCell(debit) ? credit : debit);
    const isDebit = !emptyCell(debit);
    const contradicts = read !== null && (isDebit ? read.sign === '+' || read.marker === 'C' : read.cents < 0n);
    const cents = read === null || contradicts ? null : isDebit && read.cents > 0n ? -read.cents : read.cents;
    const amount = cents === null ? '' : isDebit && !read!.text.startsWith('-') ? `-${read!.text}` : read!.text;
    const refusal =
      problem ??
      (!isDate(date)
        ? DATE_FORMAT_REFUSAL
        : !emptyCell(debit) && !emptyCell(credit)
          ? 'A linha tem crédito e débito ao mesmo tempo.'
          : emptyCell(debit) && emptyCell(credit)
            ? 'Linha sem crédito nem débito.'
            : cents === null
              ? UNREADABLE
              : undefined);
    if (!refusal) events.push({ kind: 'move', cents: cents! });
    movements.push(movement(refusal, amount));
    if (balanceCents !== null) events.push({ kind: 'balance', cents: balanceCents, line: record.lineNumber });
  }
  return build('BRADESCO', layout, movements, notes, events, hasDataAfterTotal ? 'has_data_after_total' : undefined);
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
