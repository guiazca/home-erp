/**
 * The one way the screens read and prefill decimal numbers (decision D8).
 *
 * Portuguese notation: the comma separates decimals; a dot or a space groups
 * thousands, so «1.234» is one thousand two hundred and thirty-four. A single
 * dot that cannot be a thousands separator («12.50») is still read as decimals.
 * Nothing is ever rounded: what cannot be read exactly is refused.
 *
 * Text in, text out. No `number` is involved (ADR-0013).
 */

import i18next from '../i18n';

// ISO 4217. Every currency not listed has two. The API keeps the same table.
const MINOR_UNITS: Record<string, number> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  CLF: 4,
  UYW: 4,
};

export const minorUnits = (currency: string): number => MINOR_UNITS[currency.toUpperCase()] ?? 2;

/** Decimals the database keeps for amounts and quantities. */
export const STORED_DECIMALS = 6;
const MAX_INTEGER_DIGITS = 14;

export interface DecimalRule {
  /** Decimal places accepted as typed. */
  maxDecimals: number;
  signed?: boolean;
  /** What the limit belongs to, for the message: a currency code. */
  unit?: string;
}

export const amountRule = (currency: string, signed = false): DecimalRule => ({
  maxDecimals: minorUnits(currency),
  signed,
  unit: currency.toUpperCase(),
});

export const quantityRule = (signed = false): DecimalRule => ({ maxDecimals: STORED_DECIMALS, signed });

export type DecimalReading =
  /** `value` is what the API takes; `grouped` says thousands separators were read. */
  { ok: true; value: string; grouped: boolean } | { ok: false; error: string };

const DOT_GROUPED = /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d+))?$/;
const SPACE_GROUPED = /^([1-9]\d{0,2}(?:[ \u00a0\u202f]\d{3})+)(?:,(\d+))?$/;
const PLAIN = /^(\d+)(?:[.,](\d+))?$/;

const fail = (error: string): DecimalReading => ({ ok: false, error });

export function readDecimal(text: string, rule: DecimalRule): DecimalReading {
  let body = text.trim();
  const negative = /^[-−]/.test(body);
  if (negative) {
    if (!rule.signed) return fail(i18next.t('amount.negativeNotAllowed', { ns: 'labels' }));
    body = body.slice(1);
  }

  const dotted = DOT_GROUPED.exec(body);
  // With three or four decimal places, «1.234» could be either reading: ask, do not guess.
  if (dotted && (rule.maxDecimals === 3 || rule.maxDecimals === 4) && /^[^.,]+\.\d{3}$/.test(body)) {
    return fail(
      i18next.t('amount.ambiguous', {
        ns: 'labels',
        value: body,
        unit: rule.unit ?? i18next.t('amount.threeDecimals', { ns: 'labels' }),
      }),
    );
  }
  const match = dotted ?? SPACE_GROUPED.exec(body) ?? PLAIN.exec(body);
  if (!match) return fail(i18next.t('amount.unreadable', { ns: 'labels' }));

  const whole = match[1]!.replace(/[ .\u00a0\u202f]/g, '').replace(/^0+(?=\d)/, '');
  const fraction = match[2] ?? '';
  if (fraction.length > rule.maxDecimals) {
    const limit =
      rule.maxDecimals === 0
        ? i18next.t('amount.decimalsNone', { ns: 'labels' })
        : i18next.t('amount.decimalsMax', { ns: 'labels', max: rule.maxDecimals });
    return fail(i18next.t('amount.decimals', { ns: 'labels', unit: rule.unit ?? i18next.t('amount.thisField', { ns: 'labels' }), limit }));
  }
  if (whole.length > MAX_INTEGER_DIGITS) return fail(i18next.t('amount.tooLarge', { ns: 'labels' }));

  const unsigned = fraction ? `${whole}.${fraction}` : whole;
  return {
    ok: true,
    value: negative && /[1-9]/.test(unsigned) ? `-${unsigned}` : unsigned,
    grouped: /[ .\u00a0\u202f]/.test(match[1]!),
  };
}

/**
 * A stored value as the text of a field: "1000.000000" → "1000,00". Written
 * without thousands separators, so the field reads back exactly the same
 * number. Decimals beyond `minDecimals` that are not zero are kept.
 */
export function toFieldText(stored: string | null | undefined, minDecimals: number): string {
  if (stored === null || stored === undefined || stored === '') return '';
  const [whole = '', fraction = ''] = stored.split('.');
  const decimals = fraction.replace(/0+$/, '').padEnd(minDecimals, '0');
  return decimals ? `${whole},${decimals}` : whole;
}

export const amountFieldText = (stored: string | null | undefined, currency: string): string => toFieldText(stored, minorUnits(currency));

/** True when two field or stored texts hold exactly the same number. */
export function sameDecimal(a: string, b: string): boolean {
  const canonical = (v: string) =>
    v
      .replace(',', '.')
      .replace(/(\.\d*?)0+$/, '$1')
      .replace(/\.$/, '');
  return canonical(a) === canonical(b);
}

/**
 * The same rule, for a field that was prefilled with a stored value: while the
 * person has not changed it, what is stored is accepted as it is, even with more
 * decimals than are accepted today. Historical values are never rewritten.
 */
export function readField(text: string, rule: DecimalRule, prefilled?: string): DecimalReading {
  if (prefilled !== undefined && prefilled !== '' && text === prefilled) {
    // The prefill is ours: comma decimals, no grouping.
    return { ok: true, value: text.replace(',', '.'), grouped: false };
  }
  return readDecimal(text, rule);
}

/**
 * About how much each installment will be, as text, or null while it cannot be
 * known. Whole minor units only; the server does the exact split.
 */
export function installmentPreview(total: string, count: string, currency: string): string | null {
  const reading = readDecimal(total, amountRule(currency));
  if (!reading.ok || !/^[1-9]\d{0,2}$/.test(count)) return null;
  const places = minorUnits(currency);
  const [whole = '', fraction = ''] = reading.value.split('.');
  const parts = BigInt(count);
  const each = (BigInt(whole + fraction.padEnd(places, '0')) + parts / 2n) / parts;
  const digits = each.toString().padStart(places + 1, '0');
  return places === 0 ? digits : `${digits.slice(0, -places)},${digits.slice(-places)}`;
}

export class UnreadableAmountError extends Error {}

/**
 * The text to send to the API. The fields block the form before this can fail;
 * if a path ever skips them, nothing is sent rather than something misread.
 */
export function toApiDecimal(text: string, rule: DecimalRule, prefilled?: string): string {
  const reading = readField(text, rule, prefilled);
  if (!reading.ok) throw new UnreadableAmountError(reading.error);
  return reading.value;
}

/**
 * Compares two decimal strings exactly (-1, 0 or 1), without `number`: a money
 * amount never loses a cent to a float comparison. Both sides are scaled to the
 * longer fraction, so no digit is dropped. A comma or any other text is refused.
 */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const parts = (text: string) => {
    const match = /^([-+]?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
    if (!match) throw new RangeError('compareDecimal expects a decimal number with a dot, for example 12.50');
    return { negative: match[1] === '-', whole: match[2]!, fraction: match[3] ?? '' };
  };
  const x = parts(a);
  const y = parts(b);
  const scale = Math.max(x.fraction.length, y.fraction.length);
  const scaled = (p: ReturnType<typeof parts>): bigint => {
    const value = BigInt(p.whole + p.fraction.padEnd(scale, '0'));
    return p.negative ? -value : value;
  };
  const left = scaled(x);
  const right = scaled(y);
  return left === right ? 0 : left > right ? 1 : -1;
}
