import { useTranslation } from 'react-i18next';

/**
 * What the person declares when a line looks like money already recorded. Each
 * statement has its own server flag, built only here, from words the screen
 * showed and that start unmade. One never overrides the other's checks.
 */
export interface SeparateMovementStatements {
  /** The line repeats one already imported, and is another movement. */
  repeatsImportedLine?: boolean;
  /** It is not the card payment, expense or other movement already recorded with this value. */
  notThatRecordedMovement?: boolean;
}

export function separateMovementFlag({ repeatsImportedLine, notThatRecordedMovement }: SeparateMovementStatements) {
  return {
    ...(repeatsImportedLine ? { separateMovement: true as const } : {}),
    ...(notThatRecordedMovement ? { notRecordedMovement: true as const } : {}),
  };
}

export type RefusalKind = 'imported' | 'recorded';

/** The refusals one line already received, by the declaration that answers each. */
export type LineRefusals = Partial<Record<RefusalKind, string>>;

/** How the server opens each refusal a declaration can answer, by its catalog code. */
const REFUSAL_KIND = new Map<string, RefusalKind>([
  ['IMPORT_CARD_PAYMENT_LINE_IMPORTED', 'imported'],
  ['IMPORT_CARD_PAYMENT_RECORDED', 'recorded'],
  ['IMPORT_CARD_PAYMENT_RECORDED_SINCE_PREVIEW', 'recorded'],
  ['IMPORT_CARD_PAYMENT_EXPENSE_RECORDED', 'recorded'],
  ['IMPORT_CARD_PAYMENT_EXPENSE_LIKE_PAYMENT', 'recorded'],
  ['IMPORT_MOVEMENT_RECORDED_BEFORE_PREVIEW', 'recorded'],
]);
export const refusalKind = (code: string): RefusalKind | null => REFUSAL_KIND.get(code) ?? null;

/** The same line when its file is loaded again: record ids change with every batch. */
export const sameLineKey = (
  accountId: string,
  line: { lineNumber: number; date: string | null; amount: string | null; description: string | null },
): string => JSON.stringify([accountId, line.lineNumber, line.date, line.amount, line.description]);

export function SeparateMovementDeclaration({
  kind,
  line,
  checked,
  onChange,
}: {
  kind: RefusalKind;
  line: number;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const { t } = useTranslation('imports');
  return (
    <label className="row small">
      <input type="checkbox" style={{ width: 'auto' }} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {/* The line number is announced first; the visible text stays part of the name (WCAG 2.5.3, WEB-12-01). */}
      <span className="visually-hidden">{t('separate.lineLabel', { line })}</span> {t(`separate.${kind}.text`)} {t('separate.recordedNote')}
    </label>
  );
}
