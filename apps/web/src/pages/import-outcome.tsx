import { reasonText, type Reason } from '../lib/problem-text';

/**
 * What became of each line of an imported file: no line disappears silently.
 * Shared by the bank/card screen and the benefit card one.
 */

/** A line of the file that is not a record, as the server reports it. */
export interface SkippedFileLine {
  lineNumber: number;
  outcome: 'HEADER' | 'IGNORED' | 'REFUSED' | 'CONTINUATION';
  reason: Reason;
  text: string;
}

export interface FileAccounting {
  physicalLines?: number;
  skippedLines?: SkippedFileLine[];
}

export interface ConfirmResponse {
  imported: number;
  skipped: number;
  errors?: Array<{ recordId: string; message: string; reason: Reason }>;
  skippedLines?: Array<{ recordId: string; reason: Reason }>;
}

interface Line {
  id: string;
  lineNumber: number;
  verdict: 'EXACT' | 'PROBABLE' | 'NEW';
  duplicateReason: Reason | null;
  errors: Reason[];
}

export interface NotImported {
  lineNumber: number;
  reason: string;
}

/** Why a line was left out of the request. `pending` is what the screen still needed to be told. */
export function whyNotSent(line: Line, pending?: string): string {
  if (line.errors.length > 0) return `Linha com erro: ${line.errors.map(reasonText).join(' ')}`;
  const why = line.duplicateReason ? ` ${reasonText(line.duplicateReason)}` : '';
  if (line.verdict === 'EXACT') return `Não marcada: duplicado.${why}`;
  if (line.verdict === 'PROBABLE') return `Não marcada: possível duplicado.${why}`;
  return pending ?? 'Não marcada.';
}

export const NO_SUGGESTION = 'Não marcada: sem categoria sugerida; nenhuma categoria é escolhida automaticamente.';

/** Every record that was not booked, plus the refused lines of the file, in file order. */
export function notImportedLines<T extends Line>(
  records: T[],
  sentIds: Set<string>,
  result: ConfirmResponse,
  leftOut: (line: T) => string,
  fileLines: SkippedFileLine[] = [],
): NotImported[] {
  const refused = new Map((result.errors ?? []).map((e) => [e.recordId, `Recusada: ${e.message}`]));
  const already = new Map((result.skippedLines ?? []).map((e) => [e.recordId, reasonText(e.reason)]));
  const fromRecords = records.flatMap((line): NotImported[] => {
    const reason = sentIds.has(line.id) ? (refused.get(line.id) ?? already.get(line.id)) : leftOut(line);
    return reason === undefined ? [] : [{ lineNumber: line.lineNumber, reason }];
  });
  const fromFile = fileLines
    .filter((l) => l.outcome === 'REFUSED')
    .map(({ lineNumber, reason }) => ({ lineNumber, reason: reasonText(reason) }));
  return [...fromRecords, ...fromFile].sort((a, b) => a.lineNumber - b.lineNumber);
}

export function LineList({ label, lines }: { label: string; lines: NotImported[] }) {
  return (
    <ul aria-label={label}>
      {lines.map((l, i) => (
        <li key={`${l.lineNumber}-${i}`}>
          Linha {l.lineNumber}: {l.reason}
        </li>
      ))}
    </ul>
  );
}

/** The lines of the file that are not records, each with its reason. */
export function FileLines({ physicalLines, skippedLines }: FileAccounting) {
  if (!skippedLines?.length) return null;
  return (
    <div className="small">
      <p>
        {physicalLines} linhas no ficheiro; {skippedLines.length} não são registos:
      </p>
      <LineList
        label="Linhas do ficheiro que não são registos"
        lines={skippedLines.map((l) => ({ lineNumber: l.lineNumber, reason: reasonText(l.reason) }))}
      />
    </div>
  );
}
