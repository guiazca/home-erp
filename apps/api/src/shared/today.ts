import { civilDate } from './dates';

/** True when the runtime knows this IANA time zone. */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * The civil date "today" in a time zone, as the UTC-midnight Date used for every
 * date-only value. Near midnight the UTC date is a different day: in São Paulo
 * the evening of the 25th is already the 26th in UTC.
 */
export function todayIn(timeZone: string, now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: isTimeZone(timeZone) ? timeZone : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return civilDate(value('year'), value('month'), value('day'));
}
