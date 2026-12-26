import i18next from '../i18n';
import { catalogRecord } from './catalog-record';
import { minorUnits } from './amount';
import { installationLocale } from './installation';

/**
 * Formatação.
 *
 * A persistência NUNCA depende destas strings. O valor viaja como decimal em
 * string e só aqui, no último momento, se torna texto para um humano ler.
 *
 * Os montantes nunca passam por `number`, nem para apresentar: um valor grande
 * perderia cêntimos (ADR-0013). A leitura do que se escreve está em `amount.ts`.
 *
 * Regras de apresentação (todas as funções de número deste ficheiro):
 * - Separador de milhares: espaço não separável (U+00A0). O ICU de alguns
 *   ambientes usa U+202F; normaliza-se para que o mesmo texto seja igual em todo o lado.
 * - Sinal negativo: colado ao número («-1 000,00 €»), como o ICU o escreve no locale.
 * - Entrada: sempre texto decimal. O `Intl` formata a string como o decimal exato
 *   que ela escreve (ECMA-402 2023), sem passar por `number`.
 */

const NBSP = '\u00a0';
const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;

const normalizeSpaces = (text: string): string => text.replace(/\u202f/g, NBSP);

// The ES2022 typings declare `format` for numbers only; the runtime takes exact decimal strings.
const formatExactDecimal = (formatter: Intl.NumberFormat, decimal: string): string =>
  (formatter.format as unknown as (value: string) => string)(decimal);

/**
 * Moves the decimal point of a decimal string by `places` (negative: left), as
 * text. «12345678901234567.00» shifted by -2 is «123456789012345.6700»: no digit
 * is ever rounded away, so it works beyond the range of `number`.
 */
export function shiftDecimal(decimal: string, places: number): string {
  const sign = decimal.startsWith('-') ? '-' : '';
  const [whole = '', fraction = ''] = decimal.replace(/^-/, '').split('.');
  let digits = whole + fraction;
  let point = whole.length + places;
  if (point < 0) {
    digits = '0'.repeat(-point) + digits;
    point = 0;
  }
  digits = digits.padEnd(point, '0');
  const integer = digits.slice(0, point) || '0';
  const decimals = digits.slice(point);
  return `${sign}${integer}${decimals ? `.${decimals}` : ''}`;
}

export function formatMoney(amount: string, currency: string, locale = installationLocale()): string {
  const digits = minorUnits(currency);
  // `useGrouping: 'always'`: pt-PT alone leaves 4-digit numbers ungrouped ("9030,51 €"),
  // which read differently from "11 900,00 €" on the same screen.
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: 'always',
  } as unknown as Intl.NumberFormatOptions);
  return normalizeSpaces(formatExactDecimal(formatter, amount));
}

export function formatDate(iso: string, locale = installationLocale()): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    // A civil date, built at midnight UTC: read back in the device's zone it would be the day before west of UTC.
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** A month (YYYY-MM) as its name and year; text that is not one is returned as it came. */
export function formatMonth(month: string, locale = installationLocale()): string {
  const [year, number] = month.split('-').map(Number);
  if (!year || !number) return month;
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, number - 1, 1)),
  );
}

/** An instant (ISO timestamp) as local date and time. */
export function formatDateTime(iso: string, locale = installationLocale()): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

/**
 * The time of an instant (ISO timestamp) in the household's time zone, not the device's: the
 * expiry of a link must read the same to whoever is reading it. Without a usable zone, the device's.
 */
export function formatTime(iso: string, locale = installationLocale()): string {
  const options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: householdTimeZone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat(locale, options).format(new Date(iso));
  }
}

export function formatDateShort(iso: string, locale = installationLocale()): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/**
 * A decimal number of text in the reader's locale, with the grouping and
 * decimal separator of that locale. Text in, text out: nothing becomes `number`.
 * Text that is not a plain decimal is returned as it came.
 */
export function formatDecimal(decimal: string, locale = installationLocale(), options: Intl.NumberFormatOptions = {}): string {
  const text = decimal.trim();
  if (!DECIMAL_TEXT.test(text)) return decimal;
  return normalizeSpaces(formatExactDecimal(new Intl.NumberFormat(locale, options), text));
}

/** A quantity (consumption, units) with up to three decimals; never rounded beyond them. */
export function formatQuantity(value: string, locale = installationLocale()): string {
  // `useGrouping: 'always'`: pt-PT alone leaves 4-digit numbers ungrouped (see formatMoney).
  return formatDecimal(value, locale, { maximumFractionDigits: 3, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
}

/** A percentage the API sends as a decimal string («110.00» means 110 %), in the reader's locale. */
export function formatPercent(percent: string, locale = installationLocale()): string {
  const text = percent.trim();
  if (!DECIMAL_TEXT.test(text)) return percent;
  // The percent style multiplies by 100, so the fraction is the percentage moved two places left.
  const fraction = shiftDecimal(text, -2);
  const formatter = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return normalizeSpaces(formatExactDecimal(formatter, fraction));
}

/**
 * An exchange rate the API stores with 12 decimal places («0.165000000000»): the
 * same number with the decimal comma and without the zeros that add nothing.
 * Text only, never `Number`, so no digit is rounded away.
 */
export function formatRate(rate: string): string {
  const [whole = '', fraction = ''] = rate.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole},${trimmed}` : whole;
}

/**
 * The sign of a decimal text: -1, 0 or 1. Missing or unreadable text is 0, so a
 * blank amount never reads as negative. Use it instead of `Number(x) > 0`.
 */
export function signOf(decimal: string | null | undefined): -1 | 0 | 1 {
  const text = decimal?.trim() ?? '';
  if (!DECIMAL_TEXT.test(text)) return 0;
  if (!/[1-9]/.test(text)) return 0;
  return text.startsWith('-') ? -1 : 1;
}

export function isNegative(amount: string): boolean {
  return amount.trim().startsWith('-');
}

let householdTimeZone: string | undefined;

/** Set once the session is known; every default date follows it. */
export function setHouseholdTimeZone(zone: string | undefined): void {
  householdTimeZone = zone;
}

const civil = (date: Date, timeZone?: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const value = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
};

/**
 * Today's civil date in the household's time zone. Never the UTC date, which
 * near midnight is another day. Without a usable zone, the device's date.
 */
export function todayIso(now: Date = new Date()): string {
  try {
    return civil(now, householdTimeZone);
  } catch {
    return civil(now);
  }
}

export const currentMonth = (now?: Date): string => todayIso(now).slice(0, 7);

/**
 * The civil date (YYYY-MM-DD) of an instant in the household's time zone. Slicing the ISO string takes the
 * UTC date, which near midnight is another day for the household (WEB-13-05).
 */
export function civilDateOf(instant: string): string {
  const date = new Date(instant);
  try {
    return civil(date, householdTimeZone);
  } catch {
    return civil(date);
  }
}

const KIND_KEYS = ['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT', 'ADJUSTMENT', 'OPENING_BALANCE', 'BENEFIT_LOAD'] as const;
const STATEMENT_STATUS_KEYS = ['OPEN', 'CLOSED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE'] as const;

/** Rótulos legíveis para os tipos de transação. */
export const KIND_LABELS: Record<string, string> = catalogRecord(KIND_KEYS, (kind) =>
  i18next.t(`movements.kind.${kind}`, { ns: 'labels' }),
);

export const STATEMENT_STATUS_LABELS: Record<string, string> = catalogRecord(STATEMENT_STATUS_KEYS, (status) =>
  i18next.t(`movements.statement.${status}`, { ns: 'labels' }),
);

/** The label of a statement status; an unknown code reads as "unknown", never as the raw code. */
export function statementStatusLabel(status: string): string {
  return STATEMENT_STATUS_LABELS[status] ?? i18next.t('movements.statement.unknown', { ns: 'labels' });
}
