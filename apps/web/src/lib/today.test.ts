import { afterEach, describe, expect, it } from 'vitest';
import { currentMonth, setHouseholdTimeZone, todayIso } from './format';

afterEach(() => setHouseholdTimeZone(undefined));

describe('todayIso', () => {
  const saoPauloEvening = new Date('2026-12-01T01:30:00Z');
  const aucklandNight = new Date('2026-11-30T12:30:00Z');

  it('is the date in the household’s time zone, not the UTC date', () => {
    setHouseholdTimeZone('America/Sao_Paulo');
    expect([todayIso(saoPauloEvening), currentMonth(saoPauloEvening)]).toEqual(['2026-11-30', '2026-11']);
    setHouseholdTimeZone('Pacific/Auckland');
    expect([todayIso(aucklandNight), currentMonth(aucklandNight)]).toEqual(['2026-12-01', '2026-12']);
  });

  it('keeps zero-padded years, months and days', () => {
    setHouseholdTimeZone('Europe/Lisbon');
    expect(todayIso(new Date('2027-01-05T10:00:00Z'))).toBe('2027-01-05');
  });

  it('without a household yet, or with an unknown zone, uses the device date', () => {
    const noon = new Date(2026, 4, 9, 12, 0, 0);
    expect(todayIso(noon)).toBe('2026-05-09');
    setHouseholdTimeZone('Lua/Base');
    expect(todayIso(noon)).toBe('2026-05-09');
  });
});
