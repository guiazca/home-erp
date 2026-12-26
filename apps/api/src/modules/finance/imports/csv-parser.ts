import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { errorText } from '../../../shared/error-catalog';
import { isCurrencyCode } from '../../../shared/validation';
import { minorUnits } from '../../../shared/money';
import { reason, type Reason } from './reason';

/**
 * Leitor de CSV de extratos bancários.
 *
 * Escrito à mão em vez de trazer uma dependência: o formato de que precisamos é
 * pequeno e bem definido, e um leitor próprio permite preservar exatamente a
 * linha original — que é obrigatório, porque o registo importado é imutável e
 * tem de poder ser reconstruído.
 *
 * Suporta o essencial de RFC 4180: campos com aspas, aspas escapadas por
 * duplicação, e quebras de linha dentro de campos com aspas.
 */

/** One CSV record as it sits in the file, blank lines included. */
export interface CsvRecord {
  /** Physical line of the file (1-based) where the record starts. */
  lineNumber: number;
  /** The original text, one entry per physical line the record spans. */
  lines: string[];
  cells: string[];
  delimiter: string;
  /** Why the record cannot be read (a catalog code, shown to the user), or null. */
  error: Reason | null;
}

export interface ParsedRow {
  /** Physical line of the file where the row starts. */
  lineNumber: number;
  /** Cells by header name, trimmed; what the column mapping reads. */
  raw: Record<string, string>;
  /** The row as it came: stored untouched, whatever the reader understood. */
  source?: { headers: string[]; cells: string[]; text: string };
  /** The row must not be imported, for this reason (a catalog code). */
  refusal?: Reason;
}

export interface ColumnMapping {
  date: string;
  description: string;
  /** Coluna única com valor com sinal. */
  amount?: string;
  /** Ou duas colunas separadas, como muitos bancos europeus fazem. */
  debit?: string;
  credit?: string;
  currency?: string;
  externalId?: string;
  reference?: string;
  /** Formato da data no ficheiro. */
  dateFormat?: 'ISO' | 'DMY' | 'MDY';
  /** Separador decimal usado no ficheiro. */
  decimalSeparator?: ',' | '.';
}

export interface NormalizedRecord {
  lineNumber: number;
  raw: Record<string, string>;
  date: Date | null;
  amount: string | null;
  currency: string | null;
  description: string | null;
  externalId: string | null;
  fingerprint: string;
  errors: Reason[];
}

const DELIMITERS = [';', ',', '\t', '|'];
/** A quoted field longer than this is taken for a quote that was never closed. */
const MAX_QUOTED_LINES = 20;
/** No bank export is this wide; every row is stored with all of its columns. */
const MAX_COLUMNS = 200;

/**
 * Reads one record starting at physical line `start`. A quote only opens a field
 * at its beginning; anywhere else it is text (`Monitor 27"`). A quoted field
 * must close right before a separator or the end of a line.
 */
function readRecord(lines: string[], start: number, sep: string): { cells: string[]; end: number } | { error: Reason } {
  const cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let closed = false;
  for (let n = start; n < lines.length && n < start + MAX_QUOTED_LINES; n++) {
    const line = lines[n]!;
    for (let i = 0; i < line.length; i++) {
      const char = line[i]!;
      if (inQuotes) {
        if (char !== '"') field += char;
        else if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          closed = true;
        }
      } else if (char === sep) {
        cells.push(field);
        field = '';
        closed = false;
      } else if (closed) {
        if (char.trim() !== '') return { error: reason('IMPORT_REASON_QUOTE_TEXT_AFTER_CLOSE') };
      } else if (char === '"' && field.trim() === '') {
        field = '';
        inQuotes = true;
      } else {
        field += char;
      }
    }
    if (!inQuotes) {
      cells.push(field);
      return { cells, end: n };
    }
    field += '\n';
  }
  return { error: reason('IMPORT_REASON_QUOTE_NEVER_CLOSED') };
}

/**
 * Splits the text into records without losing a single physical line. CRLF, LF
 * and a lone CR all end a line. A record whose quotes cannot be read is returned
 * with an error and covers only its own line: the reader resumes on the next one.
 */
export function readCsv(content: string, delimiter?: string, limit = Number.POSITIVE_INFINITY): CsvRecord[] {
  const text = content.replace(/^\uFEFF/, ''); // remove BOM
  const sep = delimiter ?? detectDelimiter(text);
  const lines = text.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') lines.pop();

  const records: CsvRecord[] = [];
  for (let start = 0; start < lines.length && records.length < limit;) {
    const read = readRecord(lines, start, sep);
    const end = 'error' in read ? start : read.end;
    records.push({
      lineNumber: start + 1,
      lines: lines.slice(start, end + 1),
      cells: 'error' in read ? lines[start]!.split(sep) : read.cells,
      delimiter: sep,
      error: 'error' in read ? read.error : null,
    });
    start = end + 1;
  }
  return records;
}

export function isBlankRecord(record: CsvRecord): boolean {
  return !record.error && record.cells.every((cell) => cell.trim() === '');
}

/** Divide o texto em linhas de campos, respeitando aspas. Sem as linhas em branco. */
export function parseCsv(content: string, delimiter?: string): string[][] {
  return readCsv(content, delimiter)
    .filter((r) => !isBlankRecord(r))
    .map((r) => r.cells);
}

/**
 * Deteta o separador. Quando se conhecem as colunas esperadas, ganha o separador
 * que produz um cabeçalho com elas; só sem isso se conta ocorrências.
 */
export function detectDelimiter(text: string, expectedColumns: string[] = []): string {
  if (expectedColumns.length > 0) {
    const found = DELIMITERS.find((candidate) => {
      const header = readCsv(text, candidate, 30).find((r) => !isBlankRecord(r));
      const names = header?.cells.map((c) => c.trim()) ?? [];
      return expectedColumns.every((column) => names.includes(column));
    });
    if (found) return found;
  }
  // Several lines, because exports may start with a metadata block.
  const firstLine = text
    .split(/\r\n|\r|\n/)
    .slice(0, 15)
    .join('\n');
  let best = ',';
  let bestCount = 0;
  for (const candidate of DELIMITERS) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/**
 * A physical line inside a quoted field that could be a movement of its own: it
 * starts with a date, or has a date and an amount. The header's width plays no
 * part, since rows may be narrower than it.
 */
function looksLikeMovement(line: string, delimiter: string): boolean {
  const cells = line.split(delimiter).map((cell) => cell.replaceAll('"', '').trim());
  if (cells.length < 2) return false;
  const isDate = (cell: string) => parseDate(cell, 'DMY') !== null || parseDate(cell, 'MDY') !== null;
  const isAmount = (cell: string) => readAmount(cell, ',') !== null || readAmount(cell, '.') !== null;
  return isDate(cells[0]!) || (cells.some(isDate) && cells.some(isAmount));
}

/**
 * Why a data record cannot be trusted to line up with the header, or undefined.
 * Extra empty cells are harmless; extra content means the values may be shifted.
 */
export function rowProblem(record: CsvRecord, columns: number): Reason | undefined {
  if (record.error) return record.error;
  if (record.cells.slice(columns).some((cell) => cell.trim() !== '')) {
    return reason('IMPORT_REASON_TOO_MANY_CELLS', { cells: record.cells.length, columns });
  }
  const swallowed = record.lines
    .slice(1)
    .some((line) => line.split(record.delimiter).length >= Math.max(columns, 2) || looksLikeMovement(line, record.delimiter));
  if (swallowed) {
    return reason('IMPORT_REASON_QUOTE_SPANS_MOVEMENTS');
  }
  return undefined;
}

export function assertColumnLimit(headers: string[]): void {
  if (headers.length > MAX_COLUMNS) {
    throw new BadRequestException({ messageCode: 'IMPORT_TOO_MANY_COLUMNS', messageParams: { columns: headers.length, max: MAX_COLUMNS } });
  }
}

export function toParsedRow(headers: string[], record: CsvRecord): ParsedRow {
  assertColumnLimit(headers);
  const raw: Record<string, string> = {};
  headers.forEach((header, columnIndex) => {
    // A repeated header keeps the first value; a mapped one is refused earlier.
    if (!Object.hasOwn(raw, header)) raw[header] = (record.cells[columnIndex] ?? '').trim();
  });
  const refusal = rowProblem(record, headers.length);
  return {
    lineNumber: record.lineNumber,
    raw,
    source: { headers, cells: record.cells, text: record.lines.join('\n') },
    ...(refusal ? { refusal } : {}),
  };
}

/** The first non-blank record is the header; every later non-blank one is a row. */
export function toRows(records: CsvRecord[]): { headers: string[]; rows: ParsedRow[]; header: CsvRecord | null } {
  const [header, ...rest] = records.filter((r) => !isBlankRecord(r));
  if (!header) return { headers: [], rows: [], header: null };
  if (header.error) return { headers: [], rows: [], header };

  const headers = header.cells.map((h) => h.trim());
  return { headers, rows: rest.map((record) => toParsedRow(headers, record)), header };
}

/** Why the mapping cannot be applied to this header, or null: a catalog key and its values. */
export function columnProblem(headers: string[], mapping: ColumnMapping): { code: string; messageParams: Record<string, string> } | null {
  const available = errorText('IMPORT_COLUMNS_AVAILABLE', { columns: headers.join(', ') }) ?? 'IMPORT_COLUMNS_AVAILABLE';
  const roles = ['date', 'description', 'amount', 'debit', 'credit', 'currency', 'externalId', 'reference'] as const;
  for (const role of roles) {
    const column = mapping[role];
    if (!column) {
      if (role === 'date' || role === 'description') return missing(role, available);
      continue;
    }
    const matches = headers.filter((header) => header === column).length;
    if (matches === 0) return missing(role, available);
    if (matches > 1) {
      return { code: 'IMPORT_COLUMN_DUPLICATED', messageParams: { column, available } };
    }
  }
  return null;
}

function missing(role: string, available: string) {
  return {
    code: 'IMPORT_COLUMN_MISSING',
    messageParams: { role, available },
  };
}

/** The row as stored: every column under its original header, plus the original text. */
function originalRow(row: ParsedRow): Record<string, string> {
  if (!row.source) return row.raw;
  const { headers, cells, text } = row.source;
  const stored: Record<string, string> = {};
  // The next suffix to try for each name: restarting at 2 would be quadratic.
  const nextCopy = new Map<string, number>();
  for (let i = 0; i < Math.max(headers.length, cells.length); i++) {
    const name = headers[i] || `coluna ${i + 1}`;
    let key = name;
    if (Object.hasOwn(stored, key)) {
      let copy = nextCopy.get(name) ?? 2;
      while (Object.hasOwn(stored, (key = `${name} (${copy})`))) copy++;
      nextCopy.set(name, copy + 1);
    }
    stored[key] = cells[i] ?? '';
  }
  stored['__line'] = text;
  return stored;
}

/** Longest bank identifier accepted: it is indexed, so it cannot be unbounded. */
const MAX_EXTERNAL_ID = 255;

/** A time of day some exports append; the day written by the bank is the one kept. */
const TIME = '(?:[T ](?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?)?';
const ISO_DATE = new RegExp(`^(\\d{4})([-/])(\\d{1,2})\\2(\\d{1,2})${TIME}$`);
const LOCAL_DATE = new RegExp(`^(\\d{1,2})([-/.])(\\d{1,2})\\2(\\d{4}|\\d{2})${TIME}$`);

/**
 * Interpreta uma data em vários formatos comuns. A célula inteira tem de ser a
 * data: o que sobra não é ignorado.
 *
 * Não adivinha entre DMY e MDY: o formato é declarado no mapeamento. Adivinhar
 * transformaria 03/04/2026 em março ou abril consoante a sorte, e um erro
 * desses num extrato bancário é invisível até ser tarde.
 */
export function parseDate(value: string, format: 'ISO' | 'DMY' | 'MDY' = 'ISO'): Date | null {
  const trimmed = value.trim();

  // Year first is unambiguous, so it is read whatever the declared format.
  const iso = ISO_DATE.exec(trimmed);
  if (iso) {
    return buildDate(Number(iso[1]), Number(iso[3]), Number(iso[4]));
  }

  const parts = format === 'ISO' ? null : LOCAL_DATE.exec(trimmed);
  if (!parts) return null;

  const a = Number(parts[1]);
  const b = Number(parts[3]);
  let year = Number(parts[4]);
  if (parts[4]!.length === 2) year += year < 70 ? 2000 : 1900;

  const day = format === 'MDY' ? b : a;
  const month = format === 'MDY' ? a : b;

  return buildDate(year, month, day);
}

/**
 * Constrói a data validando o dia contra o comprimento real do mês.
 *
 * Sem esta validação, 31/02 passaria e o `Date` transbordaria em silêncio para
 * 3 de março — um erro que não dá erro, que é a pior espécie num extrato
 * bancário.
 */
function buildDate(year: number, month: number, day: number): Date | null {
  // A year such as 0026 or 20261 is a typing error, not a statement.
  if (year < 1900 || year > 2999 || month < 1 || month > 12 || day < 1) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > lastDay) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

export interface ReadAmount {
  /** Signed decimal string with "." and the decimals as written. */
  amount: string;
  /** Currency symbol or ISO code written next to the value, upper case. */
  currency: string | null;
  sign: '+' | '-' | null;
}

const CURRENCY = 'R\\$|US\\$|[€£¥$]|[A-Za-z]{3}';
const LEADING_CURRENCY = new RegExp(`^(?:${CURRENCY})`);
const TRAILING_CURRENCY = new RegExp(`(?:${CURRENCY})$`);
const DOLLARS = ['USD', 'CAD', 'AUD', 'NZD', 'HKD', 'SGD', 'MXN', 'ARS', 'CLP', 'COP'];
const SYMBOLS: Record<string, string[]> = {
  R$: ['BRL'],
  US$: ['USD'],
  '€': ['EUR'],
  '£': ['GBP'],
  '¥': ['JPY', 'CNY'],
  $: DOLLARS,
};

/** Limits of Decimal(20,6): beyond them the database fails or rounds in silence. */
const MAX_INTEGER_DIGITS = 14;
/** No amount is this long; it also bounds the work done on a hostile cell. */
const MAX_AMOUNT_CELL = 60;
const MAX_DECIMALS = 6;

/**
 * Reads a whole cell as one amount, or nothing. It accepts a single sign (before,
 * after or parentheses), one currency symbol or code and well-formed thousands
 * groups. Anything else is refused: no character is ever dropped.
 */
export function readAmount(value: string, decimalSeparator: ',' | '.' = '.'): ReadAmount | null {
  if (value.length > MAX_AMOUNT_CELL) return null;
  // Non-breaking spaces and the typographic minus sign have one meaning only.
  let text = value
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/\u2212/g, '-')
    .trim();
  const signs: Array<'+' | '-'> = [];
  const currencies: string[] = [];

  for (let previous = ''; previous !== text;) {
    previous = text;
    const parentheses = /^\((.*)\)$/.exec(text);
    if (parentheses) {
      signs.push('-');
      text = parentheses[1]!;
    } else if (/^[+-]/.test(text)) {
      signs.push(text[0] as '+' | '-');
      text = text.slice(1);
    } else if (text.endsWith('-')) {
      signs.push('-');
      text = text.slice(0, -1);
    } else {
      const token = LEADING_CURRENCY.exec(text) ?? TRAILING_CURRENCY.exec(text);
      if (token) {
        const code = token[0].toUpperCase();
        if (!SYMBOLS[code] && !isCurrencyCode(code)) return null;
        currencies.push(code);
        text = token.index === 0 ? text.slice(token[0].length) : text.slice(0, token.index);
      }
    }
    text = text.trim();
  }
  if (signs.length > 1 || currencies.length > 1) return null;

  const thousands = decimalSeparator === ',' ? '\\.' : ',';
  const number = new RegExp(`^([1-9]\\d{0,2}(?:(${thousands}| )\\d{3})(?:\\2\\d{3})*|\\d+)(?:\\${decimalSeparator}(\\d+))?$`).exec(text);
  if (!number) return null;

  const integer = number[1]!.replace(/\D/g, '');
  const decimals = number[3] ?? '';
  if (integer.replace(/^0+/, '').length > MAX_INTEGER_DIGITS || decimals.length > MAX_DECIMALS) return null;

  const sign = signs[0] ?? null;
  return {
    amount: `${sign === '-' ? '-' : ''}${integer}${decimals ? `.${decimals}` : ''}`,
    currency: currencies[0] ?? null,
    sign,
  };
}

/**
 * Interpreta um montante.
 *
 * Devolve string decimal — nunca `number`. Trata separadores de milhares,
 * vírgula decimal, parênteses para negativos e o sinal à direita.
 */
export function parseAmount(value: string, decimalSeparator: ',' | '.' = '.'): string | null {
  return readAmount(value, decimalSeparator)?.amount ?? null;
}

/** The ISO code of a currency written as a code, a symbol or the word euro. */
export function currencyCode(value: string): string {
  const upper = value.trim().toUpperCase();
  if (upper === 'EURO' || upper === 'EUROS') return 'EUR';
  const candidates = SYMBOLS[upper];
  return candidates?.length === 1 ? candidates[0]! : upper;
}

/**
 * One to three digits, a separator and exactly three: in a currency with fewer decimals it
 * could as well be a thousands group ("1.250" read as 1.25 instead of 1250, financial audit
 * FIN-013), a factor of a thousand nobody would see.
 */
const THOUSANDS_LOOKALIKE = /^-?[1-9]\d{0,2}\.\d{3}$/;

/**
 * Reads an amount cell of a row in a given currency, or says why it cannot. A value that may be
 * thousands is refused; other decimals beyond the currency's are kept: a statement line is taken
 * as the bank wrote it (D8 applies to what a person types).
 */
function readCell(
  row: ParsedRow,
  column: string,
  decimalSeparator: ',' | '.',
  currency: string,
): (ReadAmount & { problem?: never }) | { problem: Reason } {
  const cell = (row.raw[column] ?? '').trim();
  const read = readAmount(cell, decimalSeparator);
  if (!read) {
    const shown = cell.length > 40 ? `${cell.slice(0, 40)}…` : cell;
    return { problem: reason('IMPORT_REASON_AMOUNT_UNREADABLE', { column, shown, separator: decimalSeparator }) };
  }
  // The amount is canonical ("."), so grouped thousands ("1.250,00") never match.
  if (minorUnits(currency) < 3 && THOUSANDS_LOOKALIKE.test(read.amount)) {
    return { problem: reason('IMPORT_REASON_AMOUNT_AMBIGUOUS', { column, shown: cell, currency, separator: decimalSeparator }) };
  }
  if (read.currency && !(SYMBOLS[read.currency] ?? [read.currency]).includes(currency)) {
    return { problem: reason('IMPORT_REASON_AMOUNT_OTHER_CURRENCY', { readCurrency: read.currency, column, currency }) };
  }
  return read;
}

type MappedAmount = { amount: string } | { problem: Reason };

/** The signed amount of a row, from one column or from debit and credit. */
function rowAmount(row: ParsedRow, mapping: ColumnMapping, currency: string): MappedAmount {
  const separator = mapping.decimalSeparator ?? '.';
  const missing = { problem: reason('IMPORT_REASON_AMOUNT_MISSING') };
  // "-" is how some exports leave the unused column.
  const filled = (column: string | undefined) => !['', '-'].includes((row.raw[column ?? ''] ?? '').trim());

  if (mapping.amount) {
    if (!filled(mapping.amount)) return missing;
    const read = readCell(row, mapping.amount, separator, currency);
    return read.problem !== undefined ? read : { amount: read.amount };
  }

  const values: Array<string | null> = [];
  for (const column of [mapping.debit, mapping.credit]) {
    if (!filled(column)) {
      values.push(null);
      continue;
    }
    const read = readCell(row, column!, separator, currency);
    if (read.problem !== undefined) return read;
    // "0,00" in the unused column is empty, however many zeros it has.
    values.push(/[1-9]/.test(read.amount) ? read.amount : null);
  }
  const [debit, credit] = values as [string | null, string | null];
  if (debit && credit) return { problem: reason('IMPORT_REASON_AMOUNT_DEBIT_AND_CREDIT') };
  if (debit) return { amount: debit.startsWith('-') ? debit : `-${debit}` };
  if (credit) {
    return credit.startsWith('-') ? { problem: reason('IMPORT_REASON_CREDIT_NEGATIVE') } : { amount: credit };
  }
  return missing;
}

/** Normaliza uma descrição para comparação: minúsculas, espaços colapsados. */
export function normalizeDescription(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Impressão digital para deteção de duplicados quando não existe identificador
 * da instituição.
 *
 * Combina conta, data, valor e descrição normalizada. É deliberadamente
 * insensível a maiúsculas e pontuação, porque os bancos alteram a formatação da
 * descrição entre exportações do mesmo movimento.
 */
export function fingerprint(input: { accountId: string; date: Date | null; amount: string | null; description: string | null }): string {
  const parts = [
    input.accountId,
    input.date ? input.date.toISOString().slice(0, 10) : '',
    input.amount ?? '',
    normalizeDescription(input.description ?? ''),
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

/** Aplica o mapeamento de colunas e normaliza cada linha. */
export function normalizeRows(rows: ParsedRow[], mapping: ColumnMapping, accountId: string, defaultCurrency: string): NormalizedRecord[] {
  return rows.map((row): NormalizedRecord => {
    if (row.refusal) {
      // Nothing read from a line that does not line up can be trusted or confirmed.
      const description = (row.raw[mapping.description] ?? '').trim() || null;
      return {
        lineNumber: row.lineNumber,
        raw: originalRow(row),
        date: null,
        amount: null,
        currency: defaultCurrency,
        description,
        externalId: null,
        fingerprint: fingerprint({ accountId, date: null, amount: null, description }),
        errors: [row.refusal],
      };
    }
    const errors: Reason[] = [];

    const date = parseDate(row.raw[mapping.date] ?? '', mapping.dateFormat ?? 'ISO');
    if (!date) errors.push(reason('IMPORT_REASON_DATE_INVALID_COLUMN', { column: mapping.date }));

    // Another currency is refused: importing it would be a conversion at 1:1.
    // A real code is kept as stated, so the confirmation refuses it and says why.
    const own = defaultCurrency.toUpperCase();
    const stated = mapping.currency ? currencyCode(row.raw[mapping.currency] ?? '') : '';
    const otherCurrency = stated !== '' && stated !== own;
    const currency = !otherCurrency ? defaultCurrency : isCurrencyCode(stated) ? stated : null;
    if (otherCurrency) {
      errors.push(reason('IMPORT_REASON_OTHER_CURRENCY_LINE', { currency: stated.slice(0, 20), accountCurrency: defaultCurrency }));
    }

    let amount: string | null = null;
    if (currency) {
      const read = rowAmount(row, mapping, currency.toUpperCase());
      if ('problem' in read) errors.push(read.problem);
      else amount = read.amount;
    }

    const description = (row.raw[mapping.description] ?? '').trim() || null;
    if (!description) errors.push(reason('IMPORT_LINE_EMPTY_DESCRIPTION'));

    let externalId = mapping.externalId ? (row.raw[mapping.externalId] ?? '').trim() || null : null;
    if (externalId && externalId.length > MAX_EXTERNAL_ID) {
      errors.push(reason('IMPORT_REASON_EXTERNAL_ID_TOO_LONG', { max: MAX_EXTERNAL_ID }));
      externalId = null;
      amount = null;
    }

    // A line cut short may have its values in the wrong columns.
    const source = row.source;
    const missing = source
      ? [mapping.date, mapping.description, mapping.amount, mapping.debit, mapping.credit, mapping.currency, mapping.externalId].filter(
          (column) => column && source.headers.indexOf(column) >= source.cells.length,
        )
      : [];
    if (missing.length > 0) {
      errors.push(reason('IMPORT_REASON_TOO_FEW_COLUMNS', { missing: missing.join(', ') }));
      amount = null;
    }

    return {
      lineNumber: row.lineNumber,
      raw: originalRow(row),
      date,
      amount,
      currency,
      description,
      externalId,
      fingerprint: fingerprint({ accountId, date, amount, description }),
      errors,
    };
  });
}

/**
 * A declared day/month order that some line contradicts: the line is not a date in the declared
 * format, but is one in the other. Such a file cannot be read with either order without silently
 * swapping days and months (senior review, 01 IMP-R06). Returns the first such line, or null.
 */
export function dateFormatContradiction(rows: ParsedRow[], mapping: ColumnMapping): number | null {
  const declared = mapping.dateFormat;
  if (declared !== 'DMY' && declared !== 'MDY') return null;
  const other = declared === 'DMY' ? 'MDY' : 'DMY';
  for (const row of rows) {
    if (row.refusal) continue;
    const cell = row.raw[mapping.date] ?? '';
    if (parseDate(cell, declared) === null && parseDate(cell, other) !== null) return row.lineNumber;
  }
  return null;
}
