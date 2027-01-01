import i18next from '../i18n';
import { catalogRecord } from './catalog-record';

/** Contract of /calendar. Dates are civil dates (yyyy-mm-dd); amounts are strings. */
export interface CalendarEvent {
  id: string;
  source: string;
  date: string;
  title: string;
  detail: string | null;
  status: string;
  direction: 'OUT' | 'IN' | 'NONE';
  amount: string | null;
  outstanding: string | null;
  currency: string | null;
  countsInTotal: boolean;
  paidWithBenefit?: boolean;
  personId: string | null;
  link: string;
  manual?: { eventId: string; nominalDate: string; recurring: boolean; kind: string };
  expectedChargeId?: string;
  categoryId?: string | null;
}

export interface CalendarResponse {
  from: string;
  to: string;
  today: string;
  timezone: string;
  events: CalendarEvent[];
  totalsByCurrency: Array<{ currency: string; toPay: string; withoutAmount: number }>;
}

const SOURCE_KEYS = [
  'CARD_STATEMENT',
  'CARD_CLOSING',
  'INSTALLMENT',
  'BILL',
  'RECURRING',
  'CONTRACT',
  'BENEFIT_TOPUP',
  'WARRANTY',
  'MANUAL',
] as const;

export const SOURCE_LABELS: Record<string, string> = catalogRecord(SOURCE_KEYS, (source) =>
  i18next.t(`calendar.source.${source}`, { ns: 'labels' }),
);

const STATUS_BADGES: Record<string, string> = {
  FORECAST: 'badge--info',
  CONFIRMED: 'badge--warning',
  PARTIALLY_PAID: 'badge--warning',
  PAID: 'badge--positive',
  OVERDUE: 'badge--negative',
  CANCELLED: 'badge--neutral',
  INFO: 'badge--neutral',
};

export const STATUS_LABELS: Record<string, { label: string; badge: string }> = catalogRecord(Object.keys(STATUS_BADGES), (status) => ({
  label: i18next.t(`calendar.status.${status}`, { ns: 'labels' }),
  badge: STATUS_BADGES[status]!,
}));

/** The title in the person's language. The API sends only the product's name for the end of a warranty. */
export function eventTitle(event: Pick<CalendarEvent, 'source' | 'title'>): string {
  return event.source === 'WARRANTY' ? i18next.t('calendar.warrantyEnd', { ns: 'labels', name: event.title }) : event.title;
}

/** A received top-up is not "paid": the words follow the direction of the money. */
export function statusLabel(event: Pick<CalendarEvent, 'status' | 'direction' | 'source'>): string {
  if (event.direction === 'IN') {
    if (event.status === 'PAID' || event.status === 'PARTIALLY_PAID' || event.status === 'OVERDUE') {
      return i18next.t(`calendar.statusIn.${event.status}`, { ns: 'labels' });
    }
  }
  if (event.source === 'MANUAL' && event.status === 'PAID') return i18next.t('calendar.manualDone', { ns: 'labels' });
  return STATUS_LABELS[event.status]?.label ?? i18next.t('calendar.statusUnknown', { ns: 'labels' });
}

const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/** `yyyy-mm` → its first and last civil dates. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: iso(y, m, 1), to: iso(y, m + 1, 0) };
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return iso(y, m + delta, 1).slice(0, 7);
}

export function addIsoDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Weeks (Monday first) covering a month; null pads the days of other months. */
export function monthGrid(month: string): Array<Array<string | null>> {
  const { from, to } = monthRange(month);
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = Array.from({ length: lead }, () => null);
  for (let d = from; d <= to; d = addIsoDays(d, 1)) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
