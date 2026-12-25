/**
 * Reads the transactions of an OFX bank statement (issue #282).
 *
 * OFX is text: SGML 1.x (leaf tags without closing tags) or XML 2.x. Only the
 * fields this importer needs are read. A transaction whose date, amount or
 * description is missing or unreadable is kept as a review exception; no value is
 * inferred from anything else.
 */

export type OfxProblemCode = 'IMPORT_OFX_DATE_UNREADABLE' | 'IMPORT_OFX_AMOUNT_UNREADABLE' | 'IMPORT_LINE_EMPTY_DESCRIPTION';

export interface OfxLine {
  /** 1-based position among the transactions of the file. */
  index: number;
  /** ISO calendar date (YYYY-MM-DD), or null when DTPOSTED is not a real date. */
  date: string | null;
  /** Decimal string with two places and its sign, e.g. "-12.50". Never a float. */
  amount: string | null;
  description: string | null;
  /** FITID, the bank's own id for the transaction, when present. */
  externalId: string | null;
  /** Problems that make the line an exception for human review. Empty when it is clean. */
  problems: OfxProblemCode[];
}

export interface OfxStatement {
  /** Currency of the statement (CURDEF), uppercased, or null when the file does not say. */
  currency: string | null;
  /** ACCTID of the statement's account, as the bank wrote it. Not matched to any account here. */
  accountId: string | null;
  lines: OfxLine[];
}

export type OfxReadResult =
  { ok: true; statement: OfxStatement } | { ok: false; code: 'IMPORT_OFX_NO_TRANSACTIONS' | 'IMPORT_OFX_MULTIPLE_STATEMENTS' };

const TRANSACTION = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
/** Opening tags of bank (STMTRS) and credit-card (CCSTMTRS) statements. */
const STATEMENT_OPEN = /<(?:CC)?STMTRS>/gi;

/** The five XML entities and numeric references, which OFX text may use (`&amp;`, `&#38;`). */
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Text PostgreSQL can store: no NUL, no half of a surrogate pair, nothing past the last code point. */
const isStorableCodePoint = (code: number) => code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);

/** Decodes entities; an unknown or impossible one stays as written, so nothing is invented. */
export function decodeOfxEntities(value: string): string {
  return value.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return isStorableCodePoint(code) ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/**
 * Value of a leaf tag inside `block`, trimmed and entity-decoded; null when absent or
 * empty. Tag names are matched whatever the case of their letters, as OFX allows.
 */
function leaf(block: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  if (!match) return null;
  const value = decodeOfxEntities((match[1] ?? '').trim());
  return value === '' ? null : value;
}

/**
 * DTPOSTED is YYYYMMDD optionally followed by a time (HHMM, HHMMSS or nothing more)
 * and a zone. The first eight digits are the posting date in the bank's own zone, so
 * they are taken as they are.
 */
export function parseOfxDate(value: string | null): string | null {
  if (value === null) return null;
  const match = /^(\d{4})(\d{2})(\d{2})(?:\d{4}|\d{6})?(?:\.\d{1,3})?(?:\[[^\]]*\])?$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  const real = probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
  return real ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/**
 * TRNAMT is a decimal with a dot and at most two places. Anything else (a comma,
 * more places, letters) is not rounded or reinterpreted: it is unreadable.
 */
export function parseOfxAmount(value: string | null): string | null {
  if (value === null) return null;
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const sign = match[1] === '-' ? '-' : '';
  const cents = (match[3] ?? '').padEnd(2, '0');
  return `${sign}${match[2]}.${cents}`;
}

export function readOfx(text: string): OfxReadResult {
  const blocks = [...text.matchAll(TRANSACTION)].map((m) => m[1] ?? '');
  if (blocks.length === 0) return { ok: false, code: 'IMPORT_OFX_NO_TRANSACTIONS' };
  // One file, one account and one currency: several statements would be merged into a single
  // account. Refused whole, so that no movement is put in the wrong account silently.
  if ([...text.matchAll(STATEMENT_OPEN)].length > 1) return { ok: false, code: 'IMPORT_OFX_MULTIPLE_STATEMENTS' };

  const currencyRaw = leaf(text, 'CURDEF');
  const accountId = leaf(text, 'ACCTID');

  const lines: OfxLine[] = blocks.map((block, i) => {
    const problems: OfxProblemCode[] = [];

    const date = parseOfxDate(leaf(block, 'DTPOSTED'));
    if (date === null) problems.push('IMPORT_OFX_DATE_UNREADABLE');

    const amount = parseOfxAmount(leaf(block, 'TRNAMT'));
    if (amount === null) problems.push('IMPORT_OFX_AMOUNT_UNREADABLE');

    // NAME is the payee; MEMO is only used when the bank gave no name.
    const description = leaf(block, 'NAME') ?? leaf(block, 'MEMO');
    if (description === null) problems.push('IMPORT_LINE_EMPTY_DESCRIPTION');

    return {
      index: i + 1,
      date,
      amount,
      description,
      externalId: leaf(block, 'FITID'),
      problems,
    };
  });

  return {
    ok: true,
    statement: {
      currency: currencyRaw === null ? null : currencyRaw.toUpperCase(),
      accountId,
      lines,
    },
  };
}
