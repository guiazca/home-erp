import { formatIso } from '../../../shared/dates';
import { occurrences, type Repeat } from './occurrences';

export interface ManualSchedule {
  startDate: Date;
  frequency: string | null;
  endDate: Date | null;
}

export interface ManualOverride {
  nominalDate: Date;
  movedTo: Date | null;
  status: string | null;
}

/**
 * The occurrences of a manual event that fall in [from, to], by nominal key.
 * An occurrence moved from outside the window is still found. An override after
 * the series end only shows when the user marked it (paid, cancelled): a plain
 * move there is left behind by the end of the series (senior review, 01b FIN-33).
 */
export function manualOccurrenceDates(
  schedule: ManualSchedule,
  overrides: ManualOverride[],
  from: Date,
  to: Date,
): Array<{ key: string; date: Date; override: ManualOverride | undefined }> {
  const byKey = new Map(overrides.map((o) => [formatIso(o.nominalDate), o]));
  const inSeries = (day: Date) => day >= schedule.startDate && (schedule.endDate === null || day <= schedule.endDate);
  const inWindow = (day: Date) => day >= from && day <= to;

  const nominal = new Set(
    occurrences({ start: schedule.startDate, repeat: schedule.frequency as Repeat | null, until: schedule.endDate, from, to }).map(
      formatIso,
    ),
  );
  for (const o of overrides) {
    if (!o.status && !inSeries(o.nominalDate)) continue;
    if (inWindow(o.movedTo ?? o.nominalDate)) nominal.add(formatIso(o.nominalDate));
  }

  return [...nominal].flatMap((key) => {
    const override = byKey.get(key);
    const date = override?.movedTo ?? new Date(`${key}T00:00:00.000Z`);
    return inWindow(date) ? [{ key, date, override }] : [];
  });
}
