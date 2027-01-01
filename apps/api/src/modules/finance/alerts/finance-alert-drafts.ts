import type { AlertDraft } from '../../../platform/alerts/alert-source';
import { parseIso } from '../../../shared/dates';
import type { CalendarEvent } from '../calendar/events';

/** Days after the due date before an unrecorded payment counts as late (the bank may lag). */
export const PAYMENT_GRACE_DAYS = 5;
/** Late payments stay on the list this many days; older ones are history. */
export const PAYMENT_LATE_MAX_DAYS = 90;
/** A bill warns this many days before its date, and on the day. */
export const BILL_WARNING_DAYS = 3;
/** Contract and warranty dates warn this many days before. Only the nearer stage is sent. */
export const DATE_WARNING_DAYS = 30;
const NEAR_STAGE_DAYS = 7;
const DAY_MS = 86_400_000;

/** Review items that are money questions. The uncategorised list stays on its screen. */
export const REVIEW_KINDS_FOR_ALERTS = ['DISCREPANCY', 'MISSING_CHARGE', 'BENEFIT_VALIDITY'] as const;

export interface FinanceReviewRow {
  id: string;
  title: string;
}

export interface FinanceAlertInput {
  /** Calendar events from 90 days ago to 30 days ahead, seen by the shared view only. */
  events: CalendarEvent[];
  /** Names of the active contracts, by id. The calendar titles are already translated, so they are not read. */
  contractNames: ReadonlyMap<string, string>;
  /**
   * Card names of the statements in `events`, by statement id. A statement's calendar title is a sentence
   * already written in one language, so the alert carries the card's name and the web writes the sentence.
   */
  cardNames: ReadonlyMap<string, string>;
  /** Review items of the money kinds that are due for attention, already filtered for visibility and age. */
  reviews: FinanceReviewRow[];
  /** The household's civil day, at UTC midnight. */
  today: Date;
}

/** Whole days from today to the date: 0 today, positive ahead, negative behind. */
export function daysFrom(today: Date, date: string): number {
  return Math.trunc((parseIso(date).getTime() - today.getTime()) / DAY_MS);
}

/**
 * The finance alerts that are true now. Pure: the source reads the calendar, the contracts and the review
 * items, and this decides. Each key carries its stage (30 or 7 days for dates, 3 or 0 for bills), so moving
 * from one stage to the next closes the old alert and opens the new one, unread.
 */
export function financeAlertDrafts(input: FinanceAlertInput): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  const { today } = input;

  for (const e of input.events) {
    const left = daysFrom(today, e.date);
    const moneyOut = e.direction === 'OUT' && e.countsInTotal && !e.paidWithBenefit;
    if (!moneyOut) continue;
    const subject = subjectOf(e, input.cardNames);
    if (!subject) continue;

    if (left >= 0 && left <= BILL_WARNING_DAYS && isUnpaid(e)) {
      drafts.push({
        key: `bill:${e.id}:${e.date}:${left === 0 ? 0 : BILL_WARNING_DAYS}`,
        kind: 'BILL_DUE',
        params: moneyParams({ ...subject, date: e.date }, e),
        link: e.link,
      });
    }

    // A recurring charge is reported by the review item MISSING_CHARGE, which has its own tolerance.
    const late = -left;
    if (e.status === 'OVERDUE' && e.source !== 'RECURRING' && late > PAYMENT_GRACE_DAYS && late <= PAYMENT_LATE_MAX_DAYS) {
      drafts.push({
        key: `late:${e.id}:${e.date}`,
        kind: 'PAYMENT_NOT_RECORDED',
        params: moneyParams({ ...subject, date: e.date }, e),
        link: e.link,
      });
    }
  }

  for (const e of input.events) {
    const left = daysFrom(today, e.date);
    if (left < 0 || left > DATE_WARNING_DAYS) continue;

    if (e.source === 'CONTRACT' && e.contractId) {
      const name = input.contractNames.get(e.contractId);
      if (!name) continue;
      const part = e.id.split(':').at(-1);
      if (part === 'notice') {
        drafts.push({
          key: `contract:${e.contractId}:notice:${e.date}:${stageOf(left)}`,
          kind: 'CONTRACT_NOTICE',
          params: { name, date: e.date },
          link: '/contratos',
        });
      } else if (part === 'end' || part === 'lockin' || part === 'promo') {
        const kind = part === 'end' ? 'CONTRACT_END' : part === 'lockin' ? 'CONTRACT_LOCKIN_END' : 'CONTRACT_PROMO_END';
        drafts.push({
          key: `contract:${e.contractId}:${part}:${e.date}`,
          kind,
          params: { name, date: e.date },
          link: '/contratos',
        });
      }
    }

    if (e.source === 'WARRANTY') {
      const warrantyId = e.id.split(':')[1];
      if (warrantyId) {
        drafts.push({
          key: `warranty:${warrantyId}:${e.date}:${stageOf(left)}`,
          kind: 'WARRANTY_END',
          params: { name: e.title, date: e.date },
          link: '/garantias',
        });
      }
    }
  }

  for (const r of input.reviews) {
    drafts.push({ key: `review:${r.id}`, kind: 'REVIEW_ITEM', params: { title: r.title }, link: '/atencao' });
  }
  return drafts;
}

function stageOf(left: number): number {
  return left <= NEAR_STAGE_DAYS ? NEAR_STAGE_DAYS : DATE_WARNING_DAYS;
}

/**
 * What the alert is about: `card` for a card statement, `name` for everything else. Null for a statement
 * whose card cannot be read, which is then left out instead of being shown with a sentence in one language.
 */
function subjectOf(e: CalendarEvent, cardNames: ReadonlyMap<string, string>): { name: string } | { card: string } | null {
  if (e.source !== 'CARD_STATEMENT') return { name: e.title };
  const card = cardNames.get(e.id.slice(e.id.indexOf(':') + 1));
  return card ? { card } : null;
}

function isUnpaid(e: CalendarEvent): boolean {
  return e.status === 'FORECAST' || e.status === 'CONFIRMED' || e.status === 'PARTIALLY_PAID';
}

/** Name and date, plus the amount still due and its currency, when the event has a known figure. */
function moneyParams(base: Record<string, string>, e: CalendarEvent): Record<string, string> {
  const amount = e.outstanding ?? e.amount;
  return amount !== null && e.currency ? { ...base, amount, currency: e.currency } : base;
}
