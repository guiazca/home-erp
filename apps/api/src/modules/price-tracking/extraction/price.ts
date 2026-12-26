import { Decimal } from 'decimal.js';

const MAX_PRICE = new Decimal('1000000000');

// Only three shapes are accepted. Anything ambiguous is rejected, never guessed.
const EUROPEAN_THOUSANDS = /^\d{1,3}(\.\d{3})+,\d+$/;
const US_THOUSANDS = /^\d{1,3}(,\d{3})+\.\d+$/;
// One separator followed by one or two digits is a decimal; three digits could be a thousands
// separator (1.234 or 1,234), so they are refused rather than guessed.
const PLAIN = /^\d+([.,]\d{1,2})?$/;

/**
 * Turns a raw price text into a decimal string with a dot, or null when it is not a
 * clear, non-negative amount. Never uses floating point arithmetic. Takes text only:
 * a JSON number has already lost the digits the site wrote (see numberPriceText).
 */
export function normalizePrice(raw: string | number | null | undefined): string | null {
  let text: string;
  if (typeof raw === 'number') {
    // A number with more than two decimals is almost always a binary float artifact (0.1 + 0.2),
    // so it is rejected rather than stored as a price.
    if (!Number.isFinite(raw)) return null;
    text = String(raw);
    if (/\.\d{3,}$/.test(text)) return null;
  } else if (typeof raw === 'string') {
    text = raw.trim();
  } else {
    return null;
  }
  if (text === '') return null;

  let canonical: string;
  if (EUROPEAN_THOUSANDS.test(text)) {
    canonical = text.replace(/\./g, '').replace(',', '.');
  } else if (US_THOUSANDS.test(text)) {
    canonical = text.replace(/,/g, '');
  } else if (PLAIN.test(text)) {
    canonical = text.replace(',', '.');
  } else {
    return null;
  }

  const value = new Decimal(canonical);
  if (!value.isFinite() || value.gt(MAX_PRICE)) return null;
  return value.toString();
}

/**
 * A JSON-LD number as price text. Only a number that prints with at most two decimals is
 * taken, so a binary artefact such as 19.999999999999996 is rejected, not stored (L03-07).
 */
export function numberPriceText(raw: number): string | null {
  if (!Number.isFinite(raw)) return null;
  const text = String(raw);
  return /^\d+(\.\d{1,2})?$/.test(text) ? text : null;
}
