import { add, toDecimal, toMoneyString } from '../shared/money';
import { formatIso } from '../shared/dates';

export const SOURCES = [
  'CARD_STATEMENT', 'CARD_CLOSING', 'INSTALLMENT', 'BILL', 'RECURRING', 'CONTRACT', 'BENEFIT_TOPUP', 'MANUAL',
] as const;
export type Source = (typeof SOURCES)[number];

export const STATUSES = [
  'FORECAST', 'CONFIRMED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'INFO',
] as const;
export type Status = (typeof STATUSES)[number];

export interface CalendarEvent {
  /** Stable identity: source + origin id (+ nominal date). A moved date keeps it. */
  id: string;
  source: Source;
  date: string;
  title: string;
  detail: string | null;
  status: Status;
  /** OUT: money to pay; IN: money or benefit expected; NONE: information. */
  direction: 'OUT' | 'IN' | 'NONE';
  amount: string | null;
  /** What is still to pay; null when there is no known figure. */
  outstanding: string | null;
  currency: string | null;
  /** False for lines already inside another event (an installment inside its statement). */
  countsInTotal: boolean;
  personId: string | null;
  /** Route of the web application that shows the origin. */
  link: string;
  manual?: { eventId: string; nominalDate: string; recurring: boolean; kind: string };
}

/**
 * Payment state of something with a known amount. A date going by never marks
 * anything as paid; it only makes what is unpaid overdue.
 */
export function paymentStatus(input: {
  total: string;
  paid: string;
  due: Date;
  today: Date;
  /** What an unpaid, not yet due item is. */
  open: 'FORECAST' | 'CONFIRMED';
}): { status: Status; outstanding: string } {
  const total = toDecimal(input.total);
  const paid = toDecimal(input.paid);
  const left = total.minus(paid);
  const outstanding = toMoneyString(left.isNegative() ? toDecimal('0') : left);
  if (total.greaterThan(0) && !left.greaterThan(0)) return { status: 'PAID', outstanding };
  if (input.due < input.today) return { status: 'OVERDUE', outstanding };
  return { status: paid.greaterThan(0) ? 'PARTIALLY_PAID' : input.open, outstanding };
}

/** Money still to pay per currency. Never adds currencies; never counts a line twice. */
export function totalsByCurrency(events: CalendarEvent[]): Array<{ currency: string; toPay: string; withoutAmount: number }> {
  const totals = new Map<string, { toPay: string; withoutAmount: number }>();
  for (const e of events) {
    if (e.direction !== 'OUT' || !e.countsInTotal || !e.currency) continue;
    if (e.status === 'PAID' || e.status === 'CANCELLED' || e.status === 'INFO') continue;
    const entry = totals.get(e.currency) ?? { toPay: '0', withoutAmount: 0 };
    if (e.outstanding === null) entry.withoutAmount += 1;
    else entry.toPay = toMoneyString(add(entry.toPay, e.outstanding));
    totals.set(e.currency, entry);
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, t]) => ({ currency, toPay: toMoneyString(t.toPay), withoutAmount: t.withoutAmount }));
}

/**
 * A bill is the document of an expected charge: when a contract has both, only
 * the bill is shown. Each bill replaces at most one occurrence, the closest one.
 */
export function supersededOccurrences(occurrenceDates: Date[], billDueDates: Date[], windowDays: number): Set<string> {
  const free = [...occurrenceDates];
  const replaced = new Set<string>();
  for (const due of [...billDueDates].sort((a, b) => a.getTime() - b.getTime())) {
    let best = -1;
    let distance = windowDays * 86_400_000 + 1;
    free.forEach((date, i) => {
      const d = Math.abs(date.getTime() - due.getTime());
      if (d < distance) {
        best = i;
        distance = d;
      }
    });
    if (best >= 0) replaced.add(formatIso(free.splice(best, 1)[0]!));
  }
  return replaced;
}
