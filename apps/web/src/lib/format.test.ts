import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatRate, isNegative, formatPercent } from './format';

// O Intl usa espaços não separáveis; normalizam-se para comparar texto legível.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('formatMoney', () => {
  it('formats EUR and BRL with two decimals in the requested locale', () => {
    expect(plain(formatMoney('1234.5', 'EUR'))).toBe('1 234,50 €');
    expect(plain(formatMoney('1234.5', 'BRL', 'pt-BR'))).toBe('R$ 1.234,50');
  });

  it('groups thousands the same way for every amount, four digits included', () => {
    // pt-PT by default leaves 4-digit numbers ungrouped ("9030,51 €"); the app must not.
    expect(plain(formatMoney('9030.51', 'EUR'))).toBe('9 030,51 €');
    expect(plain(formatMoney('11900', 'EUR'))).toBe('11 900,00 €');
    expect(plain(formatMoney('1000.00', 'BRL'))).toBe('1 000,00 R$');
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

describe('isNegative', () => {
  it('detects a leading minus, ignoring whitespace', () => {
    expect(isNegative('-5.00')).toBe(true);
    expect(isNegative('  -5.00')).toBe(true);
    expect(isNegative('5.00')).toBe(false);
    expect(isNegative('0')).toBe(false);
  });
});

describe('formatPercent (UI-031)', () => {
  it('segue o formato regional, com uma casa decimal', () => {
    expect(formatPercent('110.00', 'pt-PT')).toMatch(/^110,0\s?%$/);
    expect(formatPercent('85.5', 'pt-BR')).toMatch(/^85,5\s?%$/);
    expect(formatPercent('7', 'en-GB')).toBe('7.0%');
  });

  it('um valor ilegível fica como veio', () => {
    expect(formatPercent('abc', 'pt-PT')).toBe('abc');
  });
});

describe('formatRate (UI-030)', () => {
  it('writes a stored rate with a decimal comma and without the trailing zeros of its 12 places', () => {
    expect(formatRate('0.165000000000')).toBe('0,165');
    expect(formatRate('1.082300000000')).toBe('1,0823');
    expect(formatRate('1200.000000000000')).toBe('1200');
    expect(formatRate('0.000123456789')).toBe('0,000123456789');
  });
});
