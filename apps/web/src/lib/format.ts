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
 */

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
  // A string is formatted as the exact decimal it spells (ECMA-402 2023); the
  // ES2022 typings still only declare numbers.
  return (formatter.format as unknown as (value: string) => string)(amount);
}

export function formatDate(iso: string, locale = installationLocale()): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatDateShort(iso: string, locale = installationLocale()): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/** A percentage the API sends as a decimal string («110.00» means 110 %), in the reader's locale. */
export function formatPercent(percent: string, locale = installationLocale()): string {
  const value = Number(percent);
  if (percent.trim() === '' || !Number.isFinite(value)) return percent;
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value / 100);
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

const KIND_KEYS = ['EXPENSE', 'INCOME', 'TRANSFER', 'CARD_PAYMENT', 'ADJUSTMENT', 'OPENING_BALANCE', 'BENEFIT_LOAD'] as const;
const STATEMENT_STATUS_KEYS = ['OPEN', 'CLOSED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE'] as const;

/** Rótulos legíveis para os tipos de transação. */
export const KIND_LABELS: Record<string, string> = catalogRecord(KIND_KEYS, (kind) =>
  i18next.t(`movements.kind.${kind}`, { ns: 'labels' }),
);

export const STATEMENT_STATUS_LABELS: Record<string, string> = catalogRecord(STATEMENT_STATUS_KEYS, (status) =>
  i18next.t(`movements.statement.${status}`, { ns: 'labels' }),
);

