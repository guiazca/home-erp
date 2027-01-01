import { Decimal } from 'decimal.js';
import { addDays, formatIso, parseIso } from '../../../shared/dates';
import { add, toDecimal, toMoneyString } from '../../../shared/money';

export const SOURCES = [
  'CARD_STATEMENT',
  'CARD_CLOSING',
  'INSTALLMENT',
  'BILL',
  'RECURRING',
  'CONTRACT',
  'WARRANTY',
  'BENEFIT_TOPUP',
  'MANUAL',
] as const;
export type Source = (typeof SOURCES)[number];

export const STATUSES = ['FORECAST', 'CONFIRMED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'INFO'] as const;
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
  /** On a paid line linked to a movement, what that movement paid (FIN-012). */
  paidAmount?: string;
  currency: string | null;
  /** False for lines already inside another event (an installment inside its statement). */
  countsInTotal: boolean;
  /**
   * Whether the line belongs to the plan at all: the value of `countsInTotal` before the terminal
   * flags. A paid line is out of `countsInTotal` (nothing left to pay) but still in the plan, so the
   * projection shows it as realized and the month totals keep it (senior review FIN-29).
   */
  inPlan?: boolean;
  /** Paid from a meal benefit card: not bank money to pay (ADR-0017). */
  paidWithBenefit?: boolean;
  personId: string | null;
  /** Financial account or card the event belongs to, when its origin has one. Manual events and contracts have none. */
  accountId?: string | null;
  /** Category of the origin, when it has one (recurring charges). */
  categoryId?: string | null;
  /** Contract of the origin, when it has one (recurring charges and contract bills). */
  contractId?: string | null;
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
  const inPlan = e.inPlan ?? e.countsInTotal;
  if (e.status === 'PAID' || e.status === 'CANCELLED') {
    return { ...e, inPlan, countsInTotal: false, outstanding: '0.000000' };
  }
  if (e.status === 'INFO') return { ...e, inPlan, countsInTotal: false };
  return { ...e, inPlan };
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

/** Default look-ahead for deadline alerts, in days. A product choice, not a legal deadline. */
export const DEFAULT_ALERT_DAYS = 7;

export interface DeadlineAlert {
  id: string;
  source: Source;
  date: string;
  title: string;
  status: Status;
  outstanding: string | null;
  currency: string | null;
  /** Negative when overdue: days from today to the due date. */
  daysLeft: number;
  link: string;
}

/**
 * Money still to pay that is overdue or due within `days` days. Only what is
 * really unpaid: paid, cancelled, informative and benefit-paid lines never alert.
 * Read-only: nothing is stored, so an alert cannot repeat or go stale.
 */
export function deadlineAlerts(events: CalendarEvent[], today: string, days: number): DeadlineAlert[] {
  const todayDate = parseIso(today);
  const horizon = formatIso(addDays(todayDate, days));
  return events
    .filter((e) => e.direction === 'OUT' && e.countsInTotal && !e.paidWithBenefit)
    .filter(
      (e) =>
        (e.status === 'OVERDUE' || e.status === 'CONFIRMED' || e.status === 'FORECAST' || e.status === 'PARTIALLY_PAID') &&
        e.date <= horizon,
    )
    .map((e) => ({
      id: e.id,
      source: e.source,
      date: e.date,
      title: e.title,
      status: e.status,
      outstanding: e.outstanding,
      currency: e.currency,
      daysLeft: Math.trunc((parseIso(e.date).getTime() - todayDate.getTime()) / 86_400_000),
      link: e.link,
    }));
}

/** One line of the twelve-month projection: a month, a currency, and who or what it belongs to. */
export interface ProjectionRow {
  /** YYYY-MM of the event date. */
  month: string;
  currency: string;
  /** Person the events belong to; null for the household as a whole. */
  personId: string | null;
  /** Account or card the events belong to; null when their origin has none. */
  accountId: string | null;
  /** Category the events belong to; null when their origin has none. */
  categoryId: string | null;
  /** Contract the events belong to; null when their origin has none. */
  contractId: string | null;
  /** Every outgoing amount expected in the month, except cancelled and information lines. */
  planned: string;
  /** Part of `planned` still to pay: what is not yet settled. */
  committed: string;
  /** Outgoing amounts already paid in the month. */
  realized: string;
  /** Still-to-pay lines with no known figure. They are counted, never invented as zero. */
  withoutAmount: number;
  /** Lines whose amount is only a forecast, not yet confirmed by the source. */
  forecastCount: number;
}

/**
 * Commitments per month, currency, person and account (issue #2). Only lines that
 * count in the total are read, so an installment inside its card statement is not
 * counted twice, and each currency stays on its own line.
 */
export function projectionRows(events: CalendarEvent[]): ProjectionRow[] {
  const rows = new Map<string, { row: ProjectionRow; planned: Decimal; committed: Decimal; realized: Decimal }>();
  for (const e of events) {
    if (e.direction !== 'OUT' || !(e.inPlan ?? e.countsInTotal) || !e.currency) continue;
    if (e.status === 'CANCELLED' || e.status === 'INFO') continue;
    const month = e.date.slice(0, 7);
    const personId = e.personId ?? null;
    const accountId = e.accountId ?? null;
    const categoryId = e.categoryId ?? null;
    const contractId = e.contractId ?? null;
    const key = [month, e.currency, personId ?? '', accountId ?? '', categoryId ?? '', contractId ?? ''].join('|');
    const entry = rows.get(key) ?? {
      row: {
        month,
        currency: e.currency,
        personId,
        accountId,
        categoryId,
        contractId,
        planned: '0',
        committed: '0',
        realized: '0',
        withoutAmount: 0,
        forecastCount: 0,
      },
      planned: new Decimal(0),
      committed: new Decimal(0),
      realized: new Decimal(0),
    };
    if (e.amount !== null) entry.planned = entry.planned.plus(e.amount);
    if (e.status === 'PAID') {
      const settled = e.paidAmount ?? e.amount;
      if (settled !== null) entry.realized = entry.realized.plus(settled);
    } else if (e.outstanding === null) {
      entry.row.withoutAmount += 1;
    } else {
      entry.committed = entry.committed.plus(e.outstanding);
      // The part already paid of a partly paid line is realized, the rest is still committed.
      if (e.status === 'PARTIALLY_PAID' && e.amount !== null) {
        entry.realized = entry.realized.plus(new Decimal(e.amount).minus(e.outstanding));
      }
    }
    if (e.status === 'FORECAST') entry.row.forecastCount += 1;
    rows.set(key, entry);
  }
  return [...rows.values()]
    .map(({ row, planned, committed, realized }) => ({
      ...row,
      planned: toMoneyString(planned),
      committed: toMoneyString(committed),
      realized: toMoneyString(realized),
    }))
    .sort(
      (a, b) =>
        a.month.localeCompare(b.month) ||
        a.currency.localeCompare(b.currency) ||
        (a.personId ?? '').localeCompare(b.personId ?? '') ||
        (a.accountId ?? '').localeCompare(b.accountId ?? '') ||
        (a.categoryId ?? '').localeCompare(b.categoryId ?? '') ||
        (a.contractId ?? '').localeCompare(b.contractId ?? ''),
    );
}

/**
 * Expected money in and out per month and currency (issue #533). Same lines as
 * `projectionRows`: cancelled, information and non-counting lines are left out.
 * Amounts are planned figures, so `net` is `incoming - outgoing` in one currency
 * only. Lines without a figure are counted, never added as zero.
 */
export interface MonthlyTotal {
  /** YYYY-MM of the event date. */
  month: string;
  currency: string;
  /** Sum of expected income lines with a figure. */
  incoming: string;
  /** Income lines with no known figure. */
  incomingWithoutAmount: number;
  /** Sum of expected outgoing lines with a figure (the `planned` of the rows). */
  outgoing: string;
  /** `incoming - outgoing`. Partial when `incomingWithoutAmount` is above zero. */
  net: string;
}

export function monthlyTotals(events: CalendarEvent[]): MonthlyTotal[] {
  const totals = new Map<string, { month: string; currency: string; incoming: Decimal; withoutAmount: number; outgoing: Decimal }>();
  for (const e of events) {
    if (!(e.inPlan ?? e.countsInTotal) || !e.currency) continue;
    if (e.direction === 'NONE' || e.status === 'CANCELLED' || e.status === 'INFO') continue;
    const month = e.date.slice(0, 7);
    const key = `${month}|${e.currency}`;
    const entry = totals.get(key) ?? { month, currency: e.currency, incoming: new Decimal(0), withoutAmount: 0, outgoing: new Decimal(0) };
    if (e.direction === 'IN') {
      if (e.amount !== null) entry.incoming = entry.incoming.plus(e.amount);
      else entry.withoutAmount += 1;
    } else if (e.amount !== null) {
      entry.outgoing = entry.outgoing.plus(e.amount);
    }
    totals.set(key, entry);
  }
  return [...totals.values()]
    .map(({ month, currency, incoming, withoutAmount, outgoing }) => ({
      month,
      currency,
      incoming: toMoneyString(incoming),
      incomingWithoutAmount: withoutAmount,
      outgoing: toMoneyString(outgoing),
      net: toMoneyString(incoming.minus(outgoing)),
    }))
    .sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency));
}
