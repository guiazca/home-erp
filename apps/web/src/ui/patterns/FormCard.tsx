import { useId, type ReactNode } from 'react';
import { ErrorAlert } from '../feedback/messages';
import { Button } from '../primitives/Button';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';

export function FormCard({
  title,
  hint,
  submitLabel = 'Guardar',
  pending,
  error,
  inlineFields,
  onSubmit,
  onCancel,
  dirty = false,
  children,
}: {
  title: string;
  hint?: ReactNode;
  submitLabel?: string;
  pending?: boolean;
  error?: unknown;
  /** Fields that show their own validation message next to the control, so the alert leaves them out (#153). */
  inlineFields?: string[];
  onSubmit: () => void;
  onCancel?: () => void;
  children: ReactNode;
  /** Unsaved input: asks before the user leaves the page (UI-022). */
  dirty?: boolean;
}) {
  const titleId = useId();
  return (
    <>
    <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card form-card"
      aria-labelledby={titleId}
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) onSubmit();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {hint && <p className="small muted form-card__hint">{hint}</p>}
      <ErrorAlert error={error} inlineFields={inlineFields} />
      {children}
      <div className="row">
        <Button type="submit" busy={pending}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
    </>
  );
}
