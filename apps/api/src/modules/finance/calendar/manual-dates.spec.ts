import { describe, expect, it } from 'vitest';
import { manualOccurrenceDates } from './manual-dates';
import { parseIso } from '../../../shared/dates';

const d = parseIso;
const keys = (rows: ReturnType<typeof manualOccurrenceDates>) => rows.map((r) => `${r.key}@${r.date.toISOString().slice(0, 10)}`);

describe('manual event occurrences inside the series (senior review, 01b FIN-33)', () => {
  it('does not show a moved occurrence whose nominal date is after the series end', () => {
    const rows = manualOccurrenceDates(
      { startDate: d('2027-01-01'), frequency: 'MONTHLY', endDate: d('2027-01-31') },
      [{ nominalDate: d('2027-03-01'), movedTo: d('2027-03-05'), status: null }],
      d('2027-03-01'),
      d('2027-03-31'),
    );
    expect(rows).toEqual([]);
  });

  it('keeps an occurrence the user marked as paid even after the series end', () => {
    const rows = manualOccurrenceDates(
      { startDate: d('2026-01-01'), frequency: 'ANNUAL', endDate: d('2027-12-31') },
      [{ nominalDate: d('2028-01-01'), movedTo: null, status: 'PAID' }],
      d('2028-01-01'),
      d('2028-12-31'),
    );
    expect(keys(rows)).toEqual(['2028-01-01@2028-01-01']);
  });

  it('still shows a moved occurrence inside the series', () => {
    const rows = manualOccurrenceDates(
      { startDate: d('2027-01-01'), frequency: 'MONTHLY', endDate: null },
      [{ nominalDate: d('2027-03-01'), movedTo: d('2027-03-05'), status: null }],
      d('2027-03-01'),
      d('2027-03-31'),
    );
    expect(keys(rows)).toEqual(['2027-03-01@2027-03-05']);
  });
});
