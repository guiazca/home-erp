import { describe, expect, it } from 'vitest';
import { normalizePrice, numberPriceText } from './price';

describe('normalizePrice (exact decimal, no floats)', () => {
  it.each([
    ['19.99', '19.99'],
    ['1234.5', '1234.5'],
    ['19,99', '19.99'],
    ['1.234,56', '1234.56'],
    ['1,234.56', '1234.56'],
    ['0.1', '0.1'],
  ])('reads %s as %s', (raw, expected) => {
    expect(normalizePrice(raw)).toBe(expected);
  });

  it.each([null, undefined, '', 'abc', '-5', '0,00.00', '1e400'])('rejects %s', (raw) => {
    expect(normalizePrice(raw)).toBeNull();
  });

  it('keeps zero as a valid price', () => {
    expect(normalizePrice('0')).toBe('0');
  });

  it.each(['1.234', '1,234', '19.999', '1,500'])('rejects %s, which may be a thousands separator or a decimal', (raw) => {
    expect(normalizePrice(raw)).toBeNull();
  });

  it('accepts one or two decimal places after a single separator', () => {
    expect(normalizePrice('1,50')).toBe('1.5');
    expect(normalizePrice('1.99')).toBe('1.99');
  });
});

describe('normalizePrice numbers', () => {
  it('rejects a binary float artifact instead of storing it as a price', () => {
    expect(normalizePrice(0.1 + 0.2)).toBeNull();
  });

  it('accepts a plain number with cents', () => {
    expect(normalizePrice(19.99)).toBe('19.99');
  });
});

describe('numberPriceText (JSON-LD numbers)', () => {
  it('keeps a number that prints with at most two decimals', () => {
    expect(numberPriceText(19.99)).toBe('19.99');
    expect(numberPriceText(5)).toBe('5');
  });
  it('rejects a binary artefact and non-finite values', () => {
    expect(numberPriceText(19.999999999999996)).toBeNull();
    expect(numberPriceText(0.1 + 0.2)).toBeNull();
    expect(numberPriceText(NaN)).toBeNull();
    expect(numberPriceText(Infinity)).toBeNull();
  });
});
