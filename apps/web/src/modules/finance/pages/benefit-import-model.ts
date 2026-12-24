import type { FileAccounting } from './import-outcome';
import type { Reason } from '../../../lib/problem-text';

export interface PreviewRecord {
  id: string;
  lineNumber: number;
  date: string | null;
  amount: string | null;
  description: string | null;
  verdict: 'EXACT' | 'PROBABLE' | 'NEW';
  duplicateReason: Reason | null;
  errors: Reason[];
  suggestedCategoryId: string | null;
}

export type Preview = FileAccounting & { batchId: string; records: PreviewRecord[]; warnings: Reason[] };
export type Selection = { recordId: string } & Record<string, unknown>;

export interface Choice {
  include: boolean;
  categoryId: string;
  benefitKind: '' | 'TOP_UP' | 'REVERSAL';
  reversalOfTransactionId: string;
  separateMovement: boolean;
  notRecordedMovement: boolean;
}

export const NO_DECLARATION = { separateMovement: false, notRecordedMovement: false };

/** Column names of a CSV header line, using whichever of ; , or tab appears most. */
export function headerColumns(content: string): string[] {
  // split always returns at least one element, even for an empty string.
  const line = content.replace(/^\uFEFF/, '').split(/\r?\n/)[0]!;
  const delimiter = [';', ',', '\t'].sort((a, b) => line.split(b).length - line.split(a).length)[0]!;
  return line
    .split(delimiter)
    .map((c) => c.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}
/** Each file starts from this: nothing chosen for one file applies to the next. */
export const DEFAULT_MAPPING = { date: '', description: '', amount: '', dateFormat: 'DMY', decimalSeparator: ',' };
export const guess = (columns: string[], pattern: RegExp) => columns.find((c) => pattern.test(c)) ?? '';
