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

export interface ParsedRow {
  lineNumber: number;
  raw: Record<string, string>;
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

/** Divide o texto em linhas de campos, respeitando aspas. */
export function parseCsv(content: string, delimiter?: string): string[][] {
  const text = content.replace(/^\uFEFF/, ''); // remove BOM
  const sep = delimiter ?? detectDelimiter(text);

  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === sep) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Deteta o separador mais provável pela contagem na linha de cabeçalho. */
export function detectDelimiter(text: string): string {
  // Several lines, because exports may start with a metadata block.
  const firstLine = text.split('\n').slice(0, 15).join('\n');
  const candidates = [';', ',', '\t', '|'];
  let best = ',';
  let bestCount = 0;
  for (const candidate of candidates) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Converte linhas em objetos com as chaves do cabeçalho. */
export function toRows(
  cells: string[][],
  headerLineNumber = 1,
): { headers: string[]; rows: ParsedRow[] } {
  const [headerRow, ...rest] = cells;
  if (!headerRow) return { headers: [], rows: [] };

  const headers = headerRow.map((h) => h.trim());
  const rows: ParsedRow[] = rest.map((cellRow, index) => {
    const raw: Record<string, string> = {};
    headers.forEach((header, columnIndex) => {
      raw[header] = (cellRow[columnIndex] ?? '').trim();
    });
    return { lineNumber: headerLineNumber + index + 1, raw };
  });

  return { headers, rows };
}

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
  return rows.map((row) => {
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

    const externalId = mapping.externalId ? (row.raw[mapping.externalId] ?? '').trim() || null : null;

    return {
      lineNumber: row.lineNumber,
      raw: row.raw,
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
