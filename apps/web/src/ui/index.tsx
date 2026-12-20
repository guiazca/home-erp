import { amountRule, readField, type DecimalRule } from '../lib/amount';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { ApiError, type ProblemDetails } from '../lib/api';

export { NavMenu, type NavGroup } from './NavMenu';
export { DataTable, type Column } from './DataTable';

// --- Buttons -----------------------------------------------------------------

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
  /** Disables the button and shows what is happening. */
  busy?: boolean;
  busyLabel?: string;
};

export function Button({ variant = 'primary', busy, busyLabel = 'A guardar…', className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const classes = [variant === 'primary' ? '' : variant, className ?? ''].join(' ').trim() || undefined;
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? busyLabel : children}
    </button>
  );
}

// --- Messages and states ------------------------------------------------------

/** The message to show for a failed request; null when there is no error. */
export function problemMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError) {
    // A body without JSON (or without title or detail) must still say that the request failed.
    const problem: Partial<ProblemDetails> = error.problem ?? {};
    const fields = Object.values(problem.errors ?? {}).flat();
    const detail = problem.detail || problem.title || `Erro do servidor (HTTP ${error.status}).`;
    return fields.length ? `${detail} ${fields.join(' · ')}` : detail;
  }
  return 'Não foi possível contactar o servidor.';
}

export function Alert({ tone = 'error', children }: { tone?: 'error' | 'warning' | 'info'; children: ReactNode }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/** Shown above cached data when its refresh failed: the data may be out of date (#135). */
export function StaleDataAlert() {
  return <Alert tone="warning">Estes dados podem estar desatualizados: não foi possível atualizá-los.</Alert>;
}

export function ErrorAlert({ error }: { error: unknown }) {
  const message = problemMessage(error);
  return message ? <Alert>{message}</Alert> : null;
}

export function Loading({ label = 'A carregar…' }: { label?: string }) {
  return (
    <div className="empty" role="status">
      {label}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card empty">
      <p>{title}</p>
      {children && <p className="small">{children}</p>}
    </div>
  );
}

/** Loading and error states for one query; renders `children` only with data. */
export function QueryState<T>({
  query,
  children,
}: {
  query: { data: T | undefined; isError: boolean; error: unknown };
  children: (data: T) => ReactNode;
}) {
  // Cached data stays on screen, but a failed refresh must not pass for current data (#135).
  if (query.data !== undefined)
    return (
      <>
        {query.isError && <StaleDataAlert />}
        {children(query.data)}
      </>
    );
  if (query.isError) return <ErrorAlert error={query.error} />;
  return <Loading />;
}

/** A short status word (paid, overdue, archived) with its tone; the text carries the meaning, not the colour. */
export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'info'; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function StatCard({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'positive' | 'negative' }) {
  return (
    <div className="card">
      <div className="stat__label">{label}</div>
      <div className={`stat__value ${tone ?? ''}`}>{value}</div>
      {hint && <div className="stat__hint">{hint}</div>}
    </div>
  );
}

// --- Fields -------------------------------------------------------------------

/**
 * Ids for one field: the input's id and, when there is a hint, the id of the hint text.
 * For inputs that `Field` does not wrap, so the hint is linked the same way.
 */
export function useFieldIds(hint?: string): { id: string; hintId?: string } {
  const id = useId();
  return { id, hintId: hint ? `${id}-hint` : undefined };
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const { id, hintId } = useFieldIds(hint);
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

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'id'> & {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
};

/** Joins the description ids of the caller and of the field, so neither one replaces the other. */
function joinIds(...ids: Array<string | undefined>): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined;
}

export function TextField({ label, hint, onChange, ...rest }: InputProps) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <input {...rest} id={id} aria-describedby={joinIds(rest['aria-describedby'], describedBy)} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

type DecimalInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'pattern' | 'type'> & {
  value: string;
  onChange: (value: string) => void;
  rule: DecimalRule;
  /** What the field was filled with from a stored value; see `readField`. */
  prefilled?: string;
};

/**
 * The one decimal input of the application. The browser blocks the form while
 * the text cannot be read exactly, and the reason is shown. When thousands
 * separators were read, the number understood is shown too: never silently.
 * The value stays the typed text.
 */
export function DecimalInput({ value, onChange, rule, prefilled, ...rest }: DecimalInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const noteId = useId();
  const reading = value.trim() === '' ? null : readField(value, rule, prefilled);
  const error = reading && !reading.ok ? reading.error : '';
  const understood = reading?.ok && reading.grouped ? `Lido como ${reading.value.replace('.', ',')}${rule.unit ? ` ${rule.unit}` : ''}.` : '';
  useEffect(() => {
    ref.current?.setCustomValidity(error);
  }, [error]);
  const note = error || understood;
  return (
    <>
      <input
        {...rest}
        ref={ref}
        value={value}
        inputMode="decimal"
        aria-invalid={error ? true : undefined}
        aria-describedby={[rest['aria-describedby'], note ? noteId : undefined].filter(Boolean).join(' ') || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {note && (
        <span id={noteId} className={error ? 'small negative' : 'small muted'} aria-live="polite">
          {note}
        </span>
      )}
    </>
  );
}

export function MoneyField({
  label,
  hint,
  currency,
  signed,
  prefilled,
  placeholder = '0,00',
  ...rest
}: Omit<DecimalInputProps, 'rule' | 'id'> & { label: string; hint?: string; currency: string; signed?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <DecimalInput {...rest} id={id} aria-describedby={describedBy} placeholder={placeholder} prefilled={prefilled} rule={amountRule(currency, signed)} />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  value,
  onChange,
  children,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'id'> & {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <select {...rest} id={id} aria-describedby={joinIds(rest['aria-describedby'], describedBy)} value={value} onChange={(e) => onChange(e.target.value)}>
          {children}
        </select>
      )}
    </Field>
  );
}

/** A date in the native picker; the value is the ISO day (YYYY-MM-DD), or '' when empty or incomplete. */
export function DateField(props: Omit<InputProps, 'type'>) {
  return <TextField {...props} type="date" />;
}

/** A yes/no choice with its label beside the box. The label is the text the user reads. */
export function Checkbox({
  label,
  hint,
  checked,
  onChange,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type' | 'checked' | 'id'> & {
  label: ReactNode;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { id, hintId } = useFieldIds(hint);
  return (
    <div className="checkbox">
      <input
        {...rest}
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={joinIds(rest['aria-describedby'], hintId)}
        onChange={(e) => onChange(e.target.checked)}
      />
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && (
          <span id={hintId} className="small muted">
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}

export function FormCard({
  title,
  hint,
  submitLabel = 'Guardar',
  pending,
  error,
  onSubmit,
  onCancel,
  actions,
  children,
}: {
  title: string;
  hint?: ReactNode;
  submitLabel?: string;
  pending?: boolean;
  error?: unknown;
  onSubmit: () => void;
  onCancel?: () => void;
  /** Extra actions after the submit and cancel buttons, for example a secondary action of the form. */
  actions?: ReactNode;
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
        {actions}
      </div>
    </form>
  );
}

// --- Dialog -------------------------------------------------------------------

/**
 * Modal confirmation on the native <dialog>: focus is trapped and Escape
 * cancels. With `reasonLabel` the user must write why before confirming.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  danger,
  busy,
  reasonLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** The confirmation is being sent: the button is disabled and Escape does not cancel it. */
  busy?: boolean;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [reason, setReason] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    const opener = document.activeElement as HTMLElement | null;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => opener?.focus?.();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onConfirm(reason.trim());
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        {reasonLabel && <TextField label={reasonLabel} value={reason} onChange={setReason} required minLength={3} maxLength={500} />}
        <div className="row">
          <Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy} busyLabel="A confirmar…">
            {confirmLabel}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            Voltar
          </Button>
        </div>
      </form>
    </dialog>
  );
}
