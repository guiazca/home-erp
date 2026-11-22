import { describe, expect, it } from 'vitest';
import { dec, formatDate, formatMoney, isNegative } from './format';

// O Intl usa espaços não separáveis; normalizam-se para comparar texto legível.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('formatMoney', () => {
  it('formats EUR and BRL with two decimals in the requested locale', () => {
    expect(plain(formatMoney('1234.5', 'EUR'))).toBe('1234,50 €');
    expect(plain(formatMoney('1234.5', 'BRL', 'pt-BR'))).toBe('R$ 1.234,50');
  });

  it('keeps the sign for negative amounts', () => {
    expect(plain(formatMoney('-12.30', 'EUR'))).toBe('-12,30 €');
  });

  it('uses zero decimals for JPY and three for KWD', () => {
    expect(plain(formatMoney('1500', 'JPY', 'en-US'))).toBe('¥1,500');
    expect(plain(formatMoney('1.5', 'KWD', 'en-US'))).toContain('1.500');
  });
});

describe('formatDate', () => {
  it('does not shift the day with the local timezone', () => {
    expect(formatDate('2026-03-01', 'en-GB')).toContain('1');
    expect(formatDate('2026-12-31', 'en-GB')).toContain('31');
  });

  it('returns invalid input unchanged instead of "Invalid Date"', () => {
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDate('')).toBe('');
  });
});

describe('isNegative and dec', () => {
  it('detects a leading minus, ignoring whitespace', () => {
    expect(isNegative('-5.00')).toBe(true);
    expect(isNegative('  -5.00')).toBe(true);
    expect(isNegative('5.00')).toBe(false);
    expect(isNegative('0')).toBe(false);
  });

  it('turns a decimal comma into a point and trims', () => {
    expect(dec(' 12,50 ')).toBe('12.50');
    expect(dec('12.50')).toBe('12.50');
    expect(dec('')).toBe('');
  });
});
