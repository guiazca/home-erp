import type { Frequency } from '@prisma/client';
import { addDays, civilDate, resolveDayInMonth, toCivil } from '../shared/dates';

const MONTH_STEP: Partial<Record<Frequency, number>> = {
  MONTHLY: 1,
  BIMONTHLY: 2,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  ANNUAL: 12,
};

/**
 * Próximas `count` datas de vencimento a partir de hoje (inclusive), no dia
 * nominal da recorrência. Compara sempre a data JÁ resolvida com hoje: um
 * vencimento a 5 do mês ainda é futuro a dia 3, mesmo que a data de início
 * fosse dia 1.
 */
export function nextDueDates(
  startDate: Date,
  frequency: Frequency,
  dayOfMonth: number | null,
  count: number,
  now: Date,
): Date[] {
  const today = civilDate(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  const dates: Date[] = [];

  if (frequency === 'WEEKLY' || frequency === 'BIWEEKLY') {
    const step = frequency === 'WEEKLY' ? 7 : 14;
    let cursor = startDate;
    while (cursor < today) cursor = addDays(cursor, step);
    for (let i = 0; i < count; i++) {
      dates.push(cursor);
      cursor = addDays(cursor, step);
    }
    return dates;
  }

  const step = MONTH_STEP[frequency] ?? 1;
  const start = toCivil(startDate);
  const nominalDay = dayOfMonth ?? start.day;
  let monthIndex = start.year * 12 + (start.month - 1);
  // Limite de segurança: nunca mais do que 1200 meses de avanço.
  for (let guard = 0; guard < 1200 && dates.length < count; guard++, monthIndex += step) {
    const due = resolveDayInMonth(Math.floor(monthIndex / 12), (monthIndex % 12) + 1, nominalDay);
    if (due < today || due < startDate) continue;
    dates.push(due);
  }
  return dates;
}

const SHORT_PERIOD_DAYS: Partial<Record<Frequency, number>> = { WEEKLY: 7, BIWEEKLY: 14 };

/**
 * Whether two due dates are the same billing period of a rule: the civil month
 * for monthly and longer frequencies, less than half a step apart for weekly
 * ones. A rule has at most one charge per period (ADR-0027).
 */
export function samePeriod(frequency: Frequency, a: Date, b: Date): boolean {
  const step = SHORT_PERIOD_DAYS[frequency];
  if (step) return Math.abs(a.getTime() - b.getTime()) < Math.ceil(step / 2) * 86_400_000;
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();
}

/**
 * Whether a charge still to come belongs to the period that `today` is in. Only
 * a month has one: in a weekly or fortnightly rule the current period is the one
 * of the charge already due, and every later date is a period to come.
 */
export function isCurrentPeriod(frequency: Frequency, dueDate: Date, today: Date): boolean {
  return !SHORT_PERIOD_DAYS[frequency] && samePeriod(frequency, dueDate, today);
}
