import { addDays } from '../shared/dates';
import { add, toDecimal, toMoneyString } from '../shared/money';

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
  /** Paid from a meal benefit card: not bank money to pay (ADR-0017). */
  paidWithBenefit?: boolean;
  personId: string | null;
  /** Route of the web application that shows the origin. */
  link: string;
  manual?: { eventId: string; nominalDate: string; recurring: boolean; kind: string };
  /** An open expected charge that can be matched to the transaction that paid it. */
  expectedChargeId?: string;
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
  // A bill of zero, or in the household's favour, asks for nothing.
  if (!left.greaterThan(0)) return { status: 'PAID', outstanding };
  if (input.due < input.today) return { status: 'OVERDUE', outstanding };
  return { status: paid.greaterThan(0) ? 'PARTIALLY_PAID' : input.open, outstanding };
}

/**
 * A paid, cancelled or informative line is shown but never counts in the money
 * still to pay (ADR-0033). Its flags say so: `countsInTotal` is false and a
 * cancelled line owes nothing. Totals are the same as before.
 */
export function withTerminalStatusFlags(e: CalendarEvent): CalendarEvent {
  if (e.status === 'PAID' || e.status === 'CANCELLED') {
    return { ...e, countsInTotal: false, outstanding: '0.000000' };
  }
  if (e.status === 'INFO') return { ...e, countsInTotal: false };
  return e;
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
 * Last day to give notice of a contract. The reference date is the end of the
 * lock-in when there is one, otherwise the contract end; the basis says which, so
 * the line never presents one as the other. Without a notice period or a
 * reference date there is no deadline: nothing is invented.
 */
export function noticeDeadline(input: {
  lockInUntil: Date | null;
  endDate: Date | null;
  noticePeriodDays: number | null;
}): { date: Date; basis: 'LOCK_IN' | 'END'; reference: Date } | null {
  if (input.noticePeriodDays === null) return null;
  if (input.lockInUntil) {
    return { reference: input.lockInUntil, basis: 'LOCK_IN', date: addDays(input.lockInUntil, -input.noticePeriodDays) };
  }
  if (input.endDate) {
    return { reference: input.endDate, basis: 'END', date: addDays(input.endDate, -input.noticePeriodDays) };
  }
  return null;
}
