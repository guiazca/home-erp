import { describe, expect, it } from 'vitest';
import { normalizePrice } from './price';

describe('normalizePrice (exact decimal, no floats)', () => {
  it.each([
    ['19.99', '19.99'],
    [19.99, '19.99'],
    ['1234.5', '1234.5'],
    ['19,99', '19.99'],
    ['1.234,56', '1234.56'],
    ['1,234.56', '1234.56'],
    ['0.1', '0.1'],
  ])('reads %s as %s', (raw, expected) => {
    expect(normalizePrice(raw)).toBe(expected);
  });

  it.each([null, undefined, '', 'abc', '-5', '0,00.00', NaN, Infinity, '1e400'])('rejects %s', (raw) => {
    expect(normalizePrice(raw)).toBeNull();
  });

  it('keeps zero as a valid price', () => {
    expect(normalizePrice('0')).toBe('0');
  });
});
