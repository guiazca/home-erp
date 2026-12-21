import { isBlankRecord, type CsvRecord, type ParsedRow } from './csv-parser';
import { reason, type Reason } from './reason';

/**
 * Every physical line of the file is either a record (imported or refused with
 * its errors) or appears here with an outcome and a reason. Nothing else exists.
 */
export type LineOutcome = 'HEADER' | 'IGNORED' | 'REFUSED' | 'CONTINUATION';

export interface LineNote {
  outcome: 'IGNORED' | 'REFUSED';
  reason: Reason;
}

export interface SkippedLine {
  lineNumber: number;
  outcome: LineOutcome;
  reason: Reason;
  text: string;
}

/**
 * Walks the whole file, so the account closes by construction: a line nobody
 * claims is reported as refused instead of disappearing. `notes` are keyed by
 * the first line of a record the layout chose not to turn into a row.
 */
export function skippedLines(
  records: CsvRecord[],
  headerLine: number,
  rows: ParsedRow[],
  notes: Map<number, LineNote> = new Map(),
): SkippedLine[] {
  const byLine = new Map(rows.map((row) => [row.lineNumber, row]));
  return records.flatMap((record) => {
    const row = byLine.get(record.lineNumber);
    return record.lines.flatMap((text, offset): SkippedLine[] => {
      const lineNumber = record.lineNumber + offset;
      const line = (outcome: LineOutcome, why: Reason) => [{ lineNumber, outcome, reason: why, text }];
      if (row) {
        if (offset === 0) return [];
        return row.refusal
          ? line('REFUSED', reason('IMPORT_REASON_PART_OF_REFUSED_RECORD', { line: record.lineNumber }))
          : line('CONTINUATION', reason('IMPORT_REASON_QUOTED_CONTINUATION', { line: record.lineNumber }));
      }
      if (record.lineNumber === headerLine) return line('HEADER', reason('IMPORT_REASON_TABLE_HEADER'));
      const note = notes.get(record.lineNumber);
      if (note) return line(note.outcome, note.reason);
      if (isBlankRecord(record)) return line('IGNORED', reason('IMPORT_REASON_BLANK_LINE'));
      if (record.lineNumber < headerLine) return line('IGNORED', reason('IMPORT_REASON_BEFORE_TABLE_HEADER'));
      return line('REFUSED', reason('IMPORT_REASON_UNINTERPRETED_LINE'));
    });
  });
}

/** Portuguese warning naming the refused lines that did not become records. */
export function refusedLinesWarnings(lines: SkippedLine[]): Reason[] {
  const refused = lines.filter((l) => l.outcome === 'REFUSED').map((l) => l.lineNumber);
  if (refused.length === 0) return [];
  const shown = refused.slice(0, 20).join(', ');
  return [
    reason('IMPORT_WARNING_LINES_NOT_READ', {
      total: refused.length,
      lines: `${shown}${refused.length > 20 ? ', …' : ''}`,
    }),
  ];
}
