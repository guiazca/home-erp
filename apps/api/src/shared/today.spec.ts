import { describe, expect, it } from 'vitest';
import { isTimeZone, todayIn } from './today';
import { formatIso } from './dates';

describe('todayIn', () => {
  const day = (zone: string, instant: string) => formatIso(todayIn(zone, new Date(instant)));

  it('differs between households around midnight', () => {
    expect(day('America/Sao_Paulo', '2026-11-26T01:30:00Z')).toBe('2026-11-25');
    expect(day('Europe/Lisbon', '2026-11-26T01:30:00Z')).toBe('2026-11-26');
    expect(day('Europe/Lisbon', '2026-07-31T23:30:00Z')).toBe('2026-08-01'); // summer time, UTC+1
    expect(day('Asia/Tokyo', '2026-12-31T16:00:00Z')).toBe('2027-01-01');
  });

  it('handles leap day and falls back to UTC for an unknown zone', () => {
    expect(day('Europe/Lisbon', '2028-02-29T12:00:00Z')).toBe('2028-02-29');
    expect(day('Nowhere/City', '2026-11-26T01:30:00Z')).toBe('2026-11-26');
    expect(isTimeZone('Nowhere/City')).toBe(false);
  });
});
