import { afterEach, describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateShort,
  formatMoney,
  formatQuantity,
  formatRate,
  formatTime,
  isNegative,
  formatPercent,
  setHouseholdTimeZone,
  signOf,
  statementStatusLabel,
} from './format';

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
    expect(formatMoney('-1000.00', 'EUR')).toBe('-1\u00a0000,00\u00a0€');
  });

  it('uses one grouping character (no-break space) whatever the ICU version emits', () => {
    // Some ICU builds group pt-PT with U+202F; the app must show the same character everywhere.
    expect(formatMoney('1234567.8', 'EUR')).not.toMatch(/\u202f/);
    expect(formatMoney('1234567.8', 'EUR')).toBe('1\u00a0234\u00a0567,80\u00a0€');
  });

  it('shows zero with its currency decimals and no sign', () => {
    expect(formatMoney('0', 'EUR')).toBe('0,00\u00a0€');
    expect(formatMoney('0.000000', 'JPY', 'en-US')).toBe('¥0');
  });

  it('keeps every digit of a large amount', () => {
    expect(formatMoney('123456789012345.67', 'EUR')).toBe('123\u00a0456\u00a0789\u00a0012\u00a0345,67\u00a0€');
    expect(formatMoney('-99999999999999.999', 'BHD', 'en-US')).toBe('-BHD\u00a099,999,999,999,999.999');
    // Rounding to the currency's decimals is presentation: 6 stored places round up to 100 trillion.
    expect(formatMoney('-99999999999999.999999', 'BHD', 'en-US')).toBe('-BHD\u00a0100,000,000,000,000.000');
  });

  it('uses zero decimals for JPY and three for KWD', () => {
    expect(plain(formatMoney('1500', 'JPY', 'en-US'))).toBe('¥1,500');
    expect(plain(formatMoney('1.5', 'KWD', 'en-US'))).toContain('1.500');
  });
});

describe('statementStatusLabel', () => {
  it('names a known statement status in the catalog', () => {
    expect(statementStatusLabel('OPEN')).toBe('Em aberto');
  });

  it('never shows an unknown status code as it came', () => {
    expect(statementStatusLabel('SOMETHING_NEW')).toBe('Estado desconhecido');
  });
});

describe('formatTime', () => {
  afterEach(() => setHouseholdTimeZone(undefined));

  it('reads an instant in the household time zone, not the device one', () => {
    // 12:30 UTC is 09:30 in São Paulo (UTC-3, no daylight saving since 2019) whatever the device zone is.
    setHouseholdTimeZone('America/Sao_Paulo');
    expect(formatTime('2026-03-05T12:30:00Z', 'pt-PT')).toBe('09:30');
  });

  it('falls back to the device zone when the household zone is not usable', () => {
    setHouseholdTimeZone('Zona/Inexistente');
    expect(formatTime('2026-03-05T12:30:00Z', 'pt-PT')).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe('formatDate', () => {
  it('does not shift the day with the local timezone, and keeps the month name in its place', () => {
    expect(plain(formatDate('2026-03-01', 'en-GB'))).toBe('01 Mar 2026');
    expect(plain(formatDate('2026-12-31', 'en-GB'))).toBe('31 Dec 2026');
    expect(plain(formatDate('2026-02-28', 'en-GB'))).toBe('28 Feb 2026');
  });

  it('returns invalid input unchanged instead of "Invalid Date"', () => {
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDate('')).toBe('');
  });

  it('returns a date with a missing or zero part unchanged, never a shifted one', () => {
    expect(formatDate('2026-00-05', 'en-GB')).toBe('2026-00-05');
    expect(formatDate('2026-03-', 'en-GB')).toBe('2026-03-');
    expect(formatDate('-03-05', 'en-GB')).toBe('-03-05');
  });
});

describe('formatDateShort', () => {
  it('writes day and month without the year, with the month in its own place', () => {
    expect(plain(formatDateShort('2026-03-05', 'en-GB'))).toBe('05 Mar');
    expect(plain(formatDateShort('2026-11-30', 'en-GB'))).toBe('30 Nov');
  });

  it('returns a date with a missing part unchanged', () => {
    expect(formatDateShort('2026-13-', 'en-GB')).toBe('2026-13-');
    expect(formatDateShort('', 'en-GB')).toBe('');
  });

  it('returns a date without a year unchanged, even when day and month are present', () => {
    expect(formatDateShort('-03-05', 'en-GB')).toBe('-03-05');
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

  it('keeps every integer digit of a value beyond the safe range of `number`', () => {
    // 12345678901234567 is above 2^53: `Number` would give ...569.
    expect(plain(formatPercent('12345678901234567.00', 'en-GB'))).toBe('12,345,678,901,234,567.0%');
  });

  it('handles negative and zero percentages', () => {
    expect(plain(formatPercent('-5.25', 'pt-PT'))).toMatch(/^-5,3\s?%$|^-5,2\s?%$/);
    expect(plain(formatPercent('0', 'pt-PT'))).toMatch(/^0,0\s?%$/);
  });
});

describe('formatQuantity', () => {
  it('shows up to three decimals, grouped, without `number`', () => {
    expect(plain(formatQuantity('1234.5678', 'pt-PT'))).toBe('1 234,568');
    expect(plain(formatQuantity('12345678901234567.125', 'pt-PT'))).toBe('12 345 678 901 234 567,125');
  });

  it('keeps zero and small values exact', () => {
    expect(formatQuantity('0', 'pt-PT')).toBe('0');
    expect(plain(formatQuantity('0.001', 'pt-PT'))).toBe('0,001');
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

describe('signOf (sign of a decimal text, never a number)', () => {
  it('reads the sign of an exact decimal, including values beyond the safe range', () => {
    expect(signOf('12345678901234567.000001')).toBe(1);
    expect(signOf('-0.000001')).toBe(-1);
    expect(signOf('-12')).toBe(-1);
  });

  it('treats zero, minus zero, missing and unreadable values as zero', () => {
    expect(signOf('0')).toBe(0);
    expect(signOf('-0.00')).toBe(0);
    expect(signOf(null)).toBe(0);
    expect(signOf(undefined)).toBe(0);
    expect(signOf('abc')).toBe(0);
  });
});

// WEB-02-01: a civil date has no time zone. Formatted in the zone of the device, it showed the day before west of UTC.
describe('civil dates in every device time zone', () => {
  const original = process.env.TZ;
  afterEach(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it.each(['America/Sao_Paulo', 'Pacific/Pago_Pago', 'UTC', 'Pacific/Kiritimati'])('shows the day that was stored, in %s', (zone) => {
    process.env.TZ = zone;
    // Proves that the zone really changed: without this the test could pass in UTC and check nothing.
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);

    expect(plain(formatDate('2026-06-30', 'en-GB'))).toBe('30 Jun 2026');
    expect(plain(formatDate('2026-01-01', 'en-GB'))).toBe('01 Jan 2026');
    expect(plain(formatDateShort('2026-03-01', 'en-GB'))).toBe('01 Mar');
  });
});
