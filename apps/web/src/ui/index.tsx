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
export function problemMessage(error: unknown, { inlineFields = [] }: { inlineFields?: readonly string[] } = {}): string | null {
  if (!error) return null;
  if (error instanceof ApiError) {
    // A body without JSON (or without title or detail) must still say that the request failed.
    const problem: Partial<ProblemDetails> = error.problem ?? {};
    // Messages of fields the form shows next to their controls are not repeated here (#153).
    const fields = Object.entries(problem.errors ?? {})
      .filter(([field]) => !inlineFields.includes(field))
      .flatMap(([, messages]) => messages);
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

export function ErrorAlert({ error, inlineFields }: { error: unknown; inlineFields?: readonly string[] }) {
  const message = problemMessage(error, { inlineFields });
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
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) return <ErrorAlert error={query.error} />;
  return <Loading />;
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
 * A labelled control. A validation `error` is shown under the control and
 * linked to it (`aria-describedby`, and `invalid` for `aria-invalid`), so a
 * screen reader announces the field and its message together (#153).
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
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, describedBy, error ? true : undefined)}
      {hint && (
        <span id={hintId} className="small muted">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} className="small field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'id'> & {
  label: string;
  hint?: string;
  /** Validation message for this field, from the server. */
  error?: string;
  value: string;
  onChange: (value: string) => void;
};

export function TextField({ label, hint, error, onChange, ...rest }: InputProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy, invalid) => (
        <input {...rest} id={id} aria-describedby={describedBy} aria-invalid={invalid} onChange={(e) => onChange(e.target.value)} />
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
        <select {...rest} id={id} aria-describedby={describedBy} value={value} onChange={(e) => onChange(e.target.value)}>
          {children}
        </select>
      )}
    </Field>
  );
}

export function FormCard({
  title,
  hint,
  submitLabel = 'Guardar',
  pending,
  error,
  inlineFields,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  hint?: ReactNode;
  submitLabel?: string;
  pending?: boolean;
  error?: unknown;
  /** Fields whose message the children already show next to their control (#153). */
  inlineFields?: readonly string[];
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
  reasonLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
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
        onCancel();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(reason.trim());
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        {reasonLabel && <TextField label={reasonLabel} value={reason} onChange={setReason} required minLength={3} maxLength={500} />}
        <div className="row">
          <Button type="submit" variant={danger ? 'danger' : 'primary'}>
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
