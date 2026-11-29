/**
 * What the person declares when a line looks like money already recorded. The
 * server flag is built only here, from statements the screen showed in words and
 * that start unmade.
 */
export interface SeparateMovementStatements {
  /** The line repeats one already imported, and is another movement. */
  repeatsImportedLine?: boolean;
  /** It is not the card payment or expense already recorded with this value. */
  notThatRecordedMovement?: boolean;
}

export function separateMovementFlag({ repeatsImportedLine, notThatRecordedMovement }: SeparateMovementStatements) {
  return repeatsImportedLine || notThatRecordedMovement ? { separateMovement: true as const } : {};
}

/** The server opens with these words every refusal a declaration can answer. */
export const isDuplicateRefusal = (message: string): boolean => message.startsWith('Possível duplicado');

/** The same line when its file is loaded again: record ids change with every batch. */
export const sameLineKey = (
  accountId: string,
  line: { lineNumber: number; date: string | null; amount: string | null; description: string | null },
): string => JSON.stringify([accountId, line.lineNumber, line.date, line.amount, line.description]);

export function SeparateMovementDeclaration({
  line,
  checked,
  onChange,
}: {
  line: number;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="row small">
      <input
        type="checkbox"
        style={{ width: 'auto' }}
        aria-label={`Linha ${line}: declaro que é outro movimento, diferente do já importado ou registado`}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      Declaro que é outro movimento, diferente do já importado ou registado. A declaração fica registada.
    </label>
  );
}
