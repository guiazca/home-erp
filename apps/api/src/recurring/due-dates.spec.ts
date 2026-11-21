import { describe, expect, it } from 'vitest';
import { nextDueDates } from './due-dates';

const iso = (ds: Date[]) => ds.map((d) => d.toISOString().slice(0, 10));
const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('nextDueDates', () => {
  it('keeps a due date that is still ahead this month even if the start day already passed (regression)', () => {
    // Início a 1/10, dia nominal 5, hoje 3/11: o vencimento de 5/11 ainda é futuro.
    expect(iso(nextDueDates(d('2026-10-01'), 'MONTHLY', 5, 3, d('2026-11-03')))).toEqual(['2026-11-05', '2026-12-05', '2027-01-05']);
  });

  it('skips this month once the nominal day has passed', () => {
    expect(iso(nextDueDates(d('2026-10-01'), 'MONTHLY', 5, 2, d('2026-11-21')))).toEqual(['2026-12-05', '2027-01-05']);
  });

  it('includes a due date that is today', () => {
    expect(iso(nextDueDates(d('2026-10-01'), 'MONTHLY', 21, 1, d('2026-11-21')))).toEqual(['2026-11-21']);
  });

  it('clamps the nominal day to short months without drifting', () => {
    expect(iso(nextDueDates(d('2026-01-31'), 'MONTHLY', 31, 3, d('2026-01-31')))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });

  it('never returns a date before the start date', () => {
    expect(iso(nextDueDates(d('2026-12-20'), 'MONTHLY', 5, 2, d('2026-11-01')))).toEqual(['2027-01-05', '2027-02-05']);
  });

  it('supports quarterly, annual and weekly frequencies', () => {
    expect(iso(nextDueDates(d('2026-01-15'), 'QUARTERLY', 15, 2, d('2026-11-21')))).toEqual(['2027-01-15', '2027-04-15']);
    expect(iso(nextDueDates(d('2025-03-10'), 'ANNUAL', 10, 1, d('2026-11-21')))).toEqual(['2027-03-10']);
    expect(iso(nextDueDates(d('2026-11-02'), 'WEEKLY', null, 2, d('2026-11-21')))).toEqual(['2026-11-23', '2026-11-30']);
  });
});
