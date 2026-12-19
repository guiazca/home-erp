import { useId, type ReactNode } from 'react';
import { ErrorAlert } from '../feedback/messages';
import { Button } from '../primitives/Button';

export function FormCard({
  title,
  hint,
  submitLabel = 'Guardar',
  pending,
  error,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  hint?: ReactNode;
  submitLabel?: string;
  pending?: boolean;
  error?: unknown;
  onSubmit: () => void;
  onCancel?: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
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
      <ErrorAlert error={error} />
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
  );
}
