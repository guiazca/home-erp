import { Decimal } from 'decimal.js';

const MAX_PRICE = new Decimal('1000000000');

// Only three shapes are accepted. Anything ambiguous is rejected, never guessed.
const EUROPEAN_THOUSANDS = /^\d{1,3}(\.\d{3})+,\d+$/;
const US_THOUSANDS = /^\d{1,3}(,\d{3})+\.\d+$/;
const PLAIN = /^\d+([.,]\d+)?$/;

/**
 * Turns a raw price text into a decimal string with a dot, or null when it is not a
 * clear, non-negative amount. Never uses floating point arithmetic. Takes text only:
 * a JSON number has already lost the digits the site wrote (see numberPriceText).
 */
export function normalizePrice(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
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
