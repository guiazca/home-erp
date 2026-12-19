import { useId, type ReactNode } from 'react';

/** Label, hint and the id that links them to the control rendered by `children`. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, hintId)}
      {hint && (
        <span id={hintId} className="small muted">
          {hint}
        </span>
      )}
    </div>
  );
}

/** Joins the description ids of the caller and of the field, so neither one replaces the other. */
export function joinIds(...ids: Array<string | undefined>): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined;
}
