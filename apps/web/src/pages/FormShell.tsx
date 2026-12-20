import { translateError } from '../lib/idempotency';
import { UnsavedChangesGuard } from '../ui';

export function FormShell({
  title,
  hint,
  children,
  onSubmit,
  pending,
  error,
  status,
  dirty = false,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  onSubmit: () => void;
  pending: boolean;
  error: { title: string; detail?: string; status?: number } | null;
  status?: 'idle' | 'pending' | 'error' | 'uncertain';
  /** Unsaved input: asks before the user leaves the page (UI-022). */
  dirty?: boolean;
}) {
  return (
    <>
    <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card"
      style={{ marginBottom: 'var(--space-5)' }}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2>{title}</h2>
      {hint && (
        <p className="small muted" style={{ marginTop: 0 }}>
          {hint}
        </p>
      )}
      {error && (
        <div className="alert alert--error" role="alert">
          <strong>Erro:</strong> {translateError({ status: error.status, detail: error.detail, title: error.title })}
          {status === 'uncertain' && (
            <p className="small" style={{ marginTop: 'var(--space-2)' }}>
              O resultado é incerto. Revise os dados e tente novamente, ou cancele para descartar.
            </p>
          )}
        </div>
      )}
      {children}
      <button type="submit" disabled={pending || status === 'uncertain'}>
        {pending ? 'A guardar…' : status === 'uncertain' ? 'Resultado incerto' : 'Guardar'}
      </button>
    </form>
    </>
  );
}
