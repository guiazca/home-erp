import i18next from '../../../i18n';
import { reasonText, type Reason } from '../../../lib/problem-text';
import { useTranslation } from 'react-i18next';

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
  const t = (key: string, options?: object) => i18next.t(`outcome.${key}`, { ns: 'imports', ...options });
  if (line.errors.length > 0) return t('withError', { reasons: line.errors.map(reasonText).join(' ') });
  const why = line.duplicateReason ? ` ${reasonText(line.duplicateReason)}` : '';
  if (line.verdict === 'EXACT') return `${t('exact')}${why}`;
  if (line.verdict === 'PROBABLE') return `${t('probable')}${why}`;
  return pending ?? t('unmarked');
}

/** Read on use, not when the module loads: the language can change (ADR-0064). */
export const noSuggestion = (): string => i18next.t('outcome.noSuggestion', { ns: 'imports' });

/**
 * Sent lines the answer does not account for: neither booked, refused nor skipped. Their outcome is unknown,
 * so the screen says so without naming them (WEB-11-02).
 */
export function unansweredCount(sentCount: number, result: ConfirmResponse): number {
  return Math.max(0, sentCount - result.imported - (result.errors?.length ?? 0) - result.skipped);
}

/** Every record that was not booked, plus the refused lines of the file, in file order. */
export function notImportedLines<T extends Line>(
  records: T[],
  sentIds: Set<string>,
  result: ConfirmResponse,
  leftOut: (line: T) => string,
  fileLines: SkippedFileLine[] = [],
): NotImported[] {
  // The server's message is not shown: the text comes from the reason code, as for the skipped lines (WEB-11-01).
  const refused = new Map((result.errors ?? []).map((e) => [e.recordId, reasonText(e.reason)]));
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
  const { t } = useTranslation('imports');
  return (
    <ul aria-label={label}>
      {lines.map((l, i) => (
        <li key={`${l.lineNumber}-${i}`}>{t('outcome.line', { lineNumber: l.lineNumber, reason: l.reason })}</li>
      ))}
    </ul>
  );
}

/** The lines of the file that are not records, each with its reason. */
export function FileLines({ physicalLines, skippedLines }: FileAccounting) {
  const { t } = useTranslation('imports');
  if (!skippedLines?.length) return null;
  return (
    <div className="small">
      <p>{t('outcome.fileSummary', { physical: physicalLines ?? '', skipped: skippedLines.length })}</p>
      <LineList
        label={t('outcome.fileLinesLabel')}
        lines={skippedLines.map((l) => ({ lineNumber: l.lineNumber, reason: reasonText(l.reason) }))}
      />
    </div>
  );
}
