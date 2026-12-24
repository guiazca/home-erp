import { addDays, civilDate, resolveDayInMonth, toCivil } from '../../../shared/dates';

export type Repeat = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' | 'BIMONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL';

const MONTHS: Partial<Record<Repeat, number>> = { MONTHLY: 1, BIMONTHLY: 2, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12 };

/**
 * Nominal dates of a series inside [from, to]. Day 29–31 falls on the last day of
 * a shorter month and returns to the nominal day afterwards (31 Jan → 28 Feb →
 * 31 Mar). A yearly event on 29 February falls on 28 February in common years.
 */
export function occurrences(input: {
  start: Date;
  repeat: Repeat | null;
  /** Nominal day of the month; defaults to the start day. */
  dayOfMonth?: number | null;
  until?: Date | null;
  from: Date;
  to: Date;
}): Date[] {
  const { start, repeat, from, to } = input;
  const last = input.until && input.until < to ? input.until : to;
  const dates: Date[] = [];
  const keep = (date: Date) => {
    if (date >= start && date >= from && date <= last) dates.push(date);
  };

  if (!repeat) {
    keep(start);
    return dates;
  }
  if (repeat === 'WEEKLY' || repeat === 'BIWEEKLY') {
    const step = repeat === 'WEEKLY' ? 7 : 14;
    let cursor = start;
    // Jump close to the window instead of walking years week by week.
    const skip = Math.max(0, Math.floor((from.getTime() - start.getTime()) / (step * 86_400_000)));
    cursor = addDays(cursor, skip * step);
    for (; cursor <= last; cursor = addDays(cursor, step)) keep(cursor);
    return dates;
  }
  const step = MONTHS[repeat]!;
  const first = toCivil(start);
  const nominalDay = input.dayOfMonth ?? first.day;
  const startIndex = first.year * 12 + (first.month - 1);
  const fromCivil = toCivil(from);
  const skip = Math.max(0, Math.floor((fromCivil.year * 12 + (fromCivil.month - 1) - startIndex) / step) - 1);
  for (let index = startIndex + skip * step; ; index += step) {
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    if (civilDate(year, month, 1) > last) return dates;
    keep(resolveDayInMonth(year, month, nominalDay));
  }
}
