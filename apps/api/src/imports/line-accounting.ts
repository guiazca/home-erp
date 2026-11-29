import { isBlankRecord, type CsvRecord, type ParsedRow } from './csv-parser';

/**
 * Every physical line of the file is either a record (imported or refused with
 * its errors) or appears here with an outcome and a reason. Nothing else exists.
 */
export type LineOutcome = 'HEADER' | 'IGNORED' | 'REFUSED' | 'CONTINUATION';

export interface LineNote {
  outcome: 'IGNORED' | 'REFUSED';
  reason: string;
}

export interface SkippedLine {
  lineNumber: number;
  outcome: LineOutcome;
  reason: string;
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
      const line = (outcome: LineOutcome, reason: string) => [{ lineNumber, outcome, reason, text }];
      if (row) {
        if (offset === 0) return [];
        return row.refusal
          ? line('REFUSED', `Faz parte do registo recusado na linha ${record.lineNumber}.`)
          : line('CONTINUATION', `Continuação do registo da linha ${record.lineNumber} (campo entre aspas).`);
      }
      if (record.lineNumber === headerLine) return line('HEADER', 'Cabeçalho da tabela.');
      const note = notes.get(record.lineNumber);
      if (note) return line(note.outcome, note.reason);
      if (isBlankRecord(record)) return line('IGNORED', 'Linha em branco.');
      if (record.lineNumber < headerLine) return line('IGNORED', 'Informação antes do cabeçalho da tabela.');
      return line('REFUSED', 'Linha não interpretada.');
    });
  });
}

/** Portuguese warning naming the refused lines that did not become records. */
export function refusedLinesWarnings(lines: SkippedLine[]): string[] {
  const refused = lines.filter((l) => l.outcome === 'REFUSED').map((l) => l.lineNumber);
  if (refused.length === 0) return [];
  const shown = refused.slice(0, 20).join(', ');
  return [
    `${refused.length} linha(s) do ficheiro não foram lidas e não podem ser importadas: ${shown}${refused.length > 20 ? ', …' : ''}. Confirme-as no extrato.`,
  ];
}
