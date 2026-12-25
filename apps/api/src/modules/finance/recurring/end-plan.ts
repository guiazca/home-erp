import { Prisma, type Frequency } from '@prisma/client';
import { minorUnits } from '../../../shared/money';
import { nextDueDates } from './due-dates';

/**
 * How a rule that is cancelled mid-cycle is paid.
 *
 * `ADVANCE`: the cycle is paid at its start (a subscription). Cancelling stops the rule on
 * the cancel date; the cycle already paid stays paid and nothing after it is charged.
 *
 * `ARREARS`: the cycle is paid at its end (a utility bill). The last charge falls on the
 * first due date on or after the cancel date and is only for the days used, so it is
 * pre-filled with `expectedAmount ÷ base × days used`. The bank reconciliation corrects it.
 */
export type BillingTiming = 'ADVANCE' | 'ARREARS';

export interface Schedule {
  startDate: Date;
  frequency: Frequency;
  dayOfMonth: number | null;
}

const DAY_MS = 86_400_000;

/** Days a full cycle is priced over: a monthly cycle is 30 days, as agreed with the owner. */
const BASE_DAYS: Partial<Record<Frequency, number>> = {
  WEEKLY: 7,
  BIWEEKLY: 14,
  MONTHLY: 30,
  BIMONTHLY: 60,
  QUARTERLY: 90,
  SEMIANNUAL: 180,
  ANNUAL: 365,
};

function dayOf(schedule: Schedule): number {
  return schedule.dayOfMonth ?? schedule.startDate.getUTCDate();
}

/** The last due date on or before `date`, or `null` when none falls by then. */
export function dueOnOrBefore(schedule: Schedule, date: Date): Date | null {
  const span = Math.floor((date.getTime() - schedule.startDate.getTime()) / DAY_MS);
  if (span < 0) return null;
  // Weekly is the densest schedule: one due date per seven days, plus the one in progress.
  const count = Math.floor(span / 7) + 2;
  const dues = nextDueDates(schedule.startDate, schedule.frequency, dayOf(schedule), count, schedule.startDate);
  return dues.filter((d) => d <= date).at(-1) ?? null;
}

/** The first due date on or after `date`. */
export function dueOnOrAfter(schedule: Schedule, date: Date): Date {
  return nextDueDates(schedule.startDate, schedule.frequency, dayOf(schedule), 1, date)[0] ?? date;
}

export interface EndPlan {
  /** No charge falls after this day. */
  cutoff: Date;
  /** The pre-filled amount of the final charge, or `null` when it is a full charge. */
  estimate: string | null;
}

/**
 * The cut-off a cancellation date gives a rule, and the pre-filled final charge.
 *
 * `expectedAmount` is the rule's amount; `null` for a variable bill, which then has no
 * estimate unless one is given. `estimateOverride` replaces the computed estimate (the
 * owner may correct it before saving); it only applies to an `ARREARS` final charge.
 */
export function planEnd(
  schedule: Schedule,
  cancelDate: Date,
  timing: BillingTiming,
  expectedAmount: string | null,
  estimateOverride?: string,
  currency = 'EUR',
): EndPlan {
  if (timing === 'ADVANCE') return { cutoff: cancelDate, estimate: null };

  const finalCharge = dueOnOrAfter(schedule, cancelDate);
  const periodStart = dueOnOrBefore(schedule, cancelDate) ?? schedule.startDate;
  const computed = expectedAmount ? proportionalAmount(expectedAmount, schedule.frequency, periodStart, cancelDate, currency) : null;
  return { cutoff: finalCharge, estimate: estimateOverride ?? computed };
}

/** The date of the last charge a cancellation leaves, for the preview. */
export function lastChargeDate(schedule: Schedule, cancelDate: Date, timing: BillingTiming): Date {
  if (timing === 'ARREARS') return dueOnOrAfter(schedule, cancelDate);
  return dueOnOrBefore(schedule, cancelDate) ?? cancelDate;
}

/**
 * `expected ÷ base × days`, days counted from the period start to the cancel date, the
 * cancel day excluded. `null` when the cancel date is the period start: the period was
 * used in full, so the final charge is a full one.
 */
export function proportionalAmount(
  expected: string,
  frequency: Frequency,
  periodStart: Date,
  cancelDate: Date,
  currency = 'EUR',
): string | null {
  // Both dates are civil days at UTC midnight: the difference is a whole number of days.
  const days = (cancelDate.getTime() - periodStart.getTime()) / DAY_MS;
  if (days <= 0) return null;
  const base = BASE_DAYS[frequency] ?? 30;
  const used = Math.min(days, base);
  // Rounded to the currency's own minor units (FIN-12); the rounding mode is the one the schedule has always used.
  const digits = minorUnits(currency);
  return new Prisma.Decimal(expected).times(used).dividedBy(base).toDecimalPlaces(digits, Prisma.Decimal.ROUND_HALF_UP).toFixed(digits);
}
