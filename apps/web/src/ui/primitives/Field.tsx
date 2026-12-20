import { useId, type ReactNode } from 'react';

/**
 * Label, hint and the id that links them to the control rendered by `children`.
 * A validation `error` is shown under the control and linked to it, and `invalid`
 * tells the control to set aria-invalid, so a screen reader reads the field and its message together (#153).
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string, describedBy: string | undefined, invalid: boolean | undefined) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, joinIds(hintId, errorId), error ? true : undefined)}
      {hint && (
        <span id={hintId} className="small muted">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} className="small field-error">
          {error}
        </span>
      )}
    </div>
  );
}

/** Joins the description ids of the caller and of the field, so neither one replaces the other. */
export function joinIds(...ids: Array<string | undefined>): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined;
}
