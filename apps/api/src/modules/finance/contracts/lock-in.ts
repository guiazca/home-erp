import { BadRequestException } from '@nestjs/common';
import { civilDate, formatIso, parseIso, resolveDayInMonth } from '../../../shared/dates';

/** Longest lock-in a duration can ask for, in months. */
export const MAX_LOCK_IN_MONTHS = 120;

/**
 * Last day of a lock-in of `months` months from `startIso` (YYYY-MM-DD): the day
 * before the same day `months` later; when that day does not exist, the month end. Start 1 Jan + 12
 * months ends 31 Dec. Calendar arithmetic only, so no time zone can move it.
 */
export function lockInEndFromMonths(startIso: string, months: number): string {
  const start = parseIso(startIso);
  const monthIndex = start.getUTCMonth() + months;
  const sameDay = resolveDayInMonth(start.getUTCFullYear() + Math.floor(monthIndex / 12), (monthIndex % 12) + 1, start.getUTCDate());
  // FIN-68: when the start day does not exist in the target month, the lock-in runs to
  // that month's end (the clamped day itself). Otherwise it ends the day before `sameDay`.
  if (sameDay.getUTCDate() !== start.getUTCDate()) return formatIso(sameDay);
  const end = civilDate(sameDay.getUTCFullYear(), sameDay.getUTCMonth() + 1, sameDay.getUTCDate() - 1);
  return formatIso(end);
}

/** The whole number of months a stored end date closes, or null when it closes none. */
export function lockInMonthsOf(startIso: string, endIso: string): number | null {
  for (let months = 1; months <= MAX_LOCK_IN_MONTHS; months++) {
    if (lockInEndFromMonths(startIso, months) === endIso) return months;
  }
  return null;
}

export interface LockInRequest {
  /** A typed end date, or null to clear it. */
  lockInUntil?: string | null;
  /** A duration counted from the start date, or null to clear it. */
  lockInMonths?: number | null;
}

/**
 * What a request does to the stored lock-in end: the value to store, `null` to clear
 * it, or `undefined` to leave it alone. A duration and a date together are refused:
 * one of them would silently lose.
 */
export function resolveLockInUntil(input: LockInRequest, startIso: string): string | null | undefined {
  if (input.lockInMonths !== undefined && input.lockInUntil !== undefined) {
    throw new BadRequestException({ messageCode: 'CONTRACT_LOCK_IN_EXCLUSIVE' });
  }
  if (input.lockInMonths === undefined) return input.lockInUntil;
  if (input.lockInMonths === null) return null;
  return lockInEndFromMonths(startIso, input.lockInMonths);
}
