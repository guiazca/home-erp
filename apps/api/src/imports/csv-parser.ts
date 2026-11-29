import { createHash } from 'node:crypto';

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
  /** Why the record cannot be read (Portuguese, shown to the user), or null. */
  error: string | null;
}

export interface ParsedRow {
  /** Physical line of the file where the row starts. */
  lineNumber: number;
  /** Cells by header name, trimmed; what the column mapping reads. */
  raw: Record<string, string>;
  /** The row as it came: stored untouched, whatever the reader understood. */
  source?: { headers: string[]; cells: string[]; text: string };
  /** The row must not be imported, for this reason (Portuguese). */
  refusal?: string;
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
  errors: string[];
}

const DELIMITERS = [';', ',', '\t', '|'];
/** A quoted field longer than this is taken for a quote that was never closed. */
const MAX_QUOTED_LINES = 20;

/**
 * Reads one record starting at physical line `start`. A quote only opens a field
 * at its beginning; anywhere else it is text (`Monitor 27"`). A quoted field
 * must close right before a separator or the end of a line.
 */
function readRecord(lines: string[], start: number, sep: string): { cells: string[]; end: number } | { error: string } {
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
        if (char.trim() !== '') return { error: 'Aspas mal fechadas: há texto depois das aspas que fecham o campo.' };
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
  return { error: 'Aspas abertas e nunca fechadas.' };
}

/**
 * Splits the text into records without losing a single physical line. CRLF, LF
 * and a lone CR all end a line. A record whose quotes cannot be read is returned
 * with an error and covers only its own line: the reader resumes on the next one.
 */
export function readCsv(content: string, delimiter?: string, limit = Number.POSITIVE_INFINITY): CsvRecord[] {
  const text = content.replace(/^﻿/, ''); // remove BOM
  const sep = delimiter ?? detectDelimiter(text);
  const lines = text.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') lines.pop();

  const records: CsvRecord[] = [];
  for (let start = 0; start < lines.length && records.length < limit; ) {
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
  const firstLine = text.split(/\r\n|\r|\n/).slice(0, 15).join('\n');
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
 * Why a data record cannot be trusted to line up with the header, or undefined.
 * Extra empty cells are harmless; extra content means the values may be shifted.
 */
export function rowProblem(record: CsvRecord, columns: number): string | undefined {
  if (record.error) return record.error;
  if (record.cells.slice(columns).some((cell) => cell.trim() !== '')) {
    return `A linha tem ${record.cells.length} colunas e o cabeçalho ${columns}: um separador a mais deslocaria os valores.`;
  }
  const swallowed = record.lines.slice(1).some((line) => line.split(record.delimiter).length >= Math.max(columns, 2));
  if (swallowed) {
    return 'Um campo entre aspas atravessa linhas que parecem movimentos: provavelmente há aspas por fechar.';
  }
  return undefined;
}

export function toParsedRow(headers: string[], record: CsvRecord): ParsedRow {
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

/** Why the mapping cannot be applied to this header (Portuguese), or null. */
export function columnProblem(headers: string[], mapping: ColumnMapping): string | null {
  const available = `Colunas disponíveis: ${headers.join(', ')}.`;
  const roles = ['date', 'description', 'amount', 'debit', 'credit', 'currency', 'externalId', 'reference'] as const;
  for (const role of roles) {
    const column = mapping[role];
    if (!column) {
      if (role === 'date' || role === 'description') return `A coluna indicada para "${role}" não existe no ficheiro. ${available}`;
      continue;
    }
    const matches = headers.filter((header) => header === column).length;
    if (matches === 0) return `A coluna indicada para "${role}" não existe no ficheiro. ${available}`;
    if (matches > 1) return `A coluna "${column}" aparece mais do que uma vez no cabeçalho: não se sabe qual ler. ${available}`;
  }
  return null;
}

/** The row as stored: every column under its original header, plus the original text. */
function originalRow(row: ParsedRow): Record<string, string> {
  if (!row.source) return row.raw;
  const { headers, cells, text } = row.source;
  const stored: Record<string, string> = {};
  for (let i = 0; i < Math.max(headers.length, cells.length); i++) {
    const name = headers[i] || `coluna ${i + 1}`;
    let key = name;
    for (let copy = 2; Object.hasOwn(stored, key); copy++) key = `${name} (${copy})`;
    stored[key] = cells[i] ?? '';
  }
  stored['__line'] = text;
  return stored;
}

/** Longest bank identifier accepted: it is indexed, so it cannot be unbounded. */
const MAX_EXTERNAL_ID = 255;

/**
 * Interpreta uma data em vários formatos comuns.
 *
 * Não adivinha entre DMY e MDY: o formato é declarado no mapeamento. Adivinhar
 * transformaria 03/04/2026 em março ou abril consoante a sorte, e um erro
 * desses num extrato bancário é invisível até ser tarde.
 */
export function parseDate(value: string, format: 'ISO' | 'DMY' | 'MDY' = 'ISO'): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(trimmed);
  if (iso) {
    return buildDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const parts = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(trimmed);
  if (!parts) return null;

  const a = Number(parts[1]);
  const b = Number(parts[2]);
  let year = Number(parts[3]);
  if (year < 100) year += year < 70 ? 2000 : 1900;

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
  if (month < 1 || month > 12 || day < 1) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > lastDay) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Interpreta um montante.
 *
 * Devolve string decimal — nunca `number`. Trata separadores de milhares,
 * vírgula decimal, parênteses para negativos e o sinal à direita.
 */
export function parseAmount(value: string, decimalSeparator: ',' | '.' = '.'): string | null {
  let text = value.trim();
  if (!text) return null;

  let negative = false;
  // Symbols and codes go first: in "R$ -12,00" or "€-12.00" the sign is not the first character.
  text = text.replace(/[^\d.,()-]/g, '');

  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (/-$/.test(text)) {
    negative = true;
    text = text.slice(0, -1);
  }
  if (/^-/.test(text)) {
    negative = true;
    text = text.slice(1);
  }

  text = text.replace(/[^\d.,]/g, '');

  if (decimalSeparator === ',') {
    text = text.replace(/\./g, '').replace(',', '.');
  } else {
    text = text.replace(/,/g, '');
  }

  if (!/^\d+(\.\d+)?$/.test(text)) return null;

  const normalized = negative ? `-${text}` : text;
  return normalized;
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
export function fingerprint(input: {
  accountId: string;
  date: Date | null;
  amount: string | null;
  description: string | null;
}): string {
  const parts = [
    input.accountId,
    input.date ? input.date.toISOString().slice(0, 10) : '',
    input.amount ?? '',
    normalizeDescription(input.description ?? ''),
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

/** Aplica o mapeamento de colunas e normaliza cada linha. */
export function normalizeRows(
  rows: ParsedRow[],
  mapping: ColumnMapping,
  accountId: string,
  defaultCurrency: string,
): NormalizedRecord[] {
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
    const errors: string[] = [];

    const date = parseDate(row.raw[mapping.date] ?? '', mapping.dateFormat ?? 'ISO');
    if (!date) errors.push(`Data inválida na coluna "${mapping.date}".`);

    let amount: string | null = null;
    if (mapping.amount) {
      amount = parseAmount(row.raw[mapping.amount] ?? '', mapping.decimalSeparator ?? '.');
    } else {
      const debit = parseAmount(row.raw[mapping.debit ?? ''] ?? '', mapping.decimalSeparator ?? '.');
      const credit = parseAmount(
        row.raw[mapping.credit ?? ''] ?? '',
        mapping.decimalSeparator ?? '.',
      );
      // "0,00" in the unused column is empty, however many zeros it has.
      const moved = (value: string | null) => value !== null && /[1-9]/.test(value);
      if (moved(debit)) amount = debit!.startsWith('-') ? debit : `-${debit}`;
      else if (moved(credit)) amount = credit!.replace(/^-/, '');
    }
    if (!amount) errors.push('Montante inválido ou ausente.');

    const description = (row.raw[mapping.description] ?? '').trim() || null;
    if (!description) errors.push('Descrição vazia.');

    const currency = mapping.currency
      ? (row.raw[mapping.currency] ?? '').trim().toUpperCase() || defaultCurrency
      : defaultCurrency;

    let externalId = mapping.externalId ? (row.raw[mapping.externalId] ?? '').trim() || null : null;
    if (externalId && externalId.length > MAX_EXTERNAL_ID) {
      errors.push(`Identificador com mais de ${MAX_EXTERNAL_ID} caracteres.`);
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
      errors.push(`A linha tem menos colunas que o cabeçalho: falta ${missing.join(', ')}.`);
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
