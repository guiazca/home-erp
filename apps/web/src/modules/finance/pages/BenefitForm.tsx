import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { amountRule } from '../../../lib/amount';
import { Button, DecimalInput, ErrorAlert, UnsavedChangesGuard, useFocusOnOpen } from '../../../ui';

export function BenefitForm({
  title,
  hint,
  submit,
  pending,
  error,
  onSubmit,
  onCancel,
  dirty = false,
  children,
}: {
  title: string;
  hint?: string;
  submit: string;
  pending: boolean;
  error: unknown;
  onSubmit: () => void;
  onCancel: () => void;
  /** Unsaved input: asks before the user leaves the page (UI-022). */
  dirty?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('benefits');
  // Every card form is opened from a button of the page: the focus moves to its title, and back on close.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {hint && (
          <p className="small muted" style={{ marginTop: 0 }}>
            {hint}
          </p>
        )}
        <ErrorAlert error={error} />
        <div className="form-row">{children}</div>
        <div className="row">
          <Button type="submit" busy={pending} busyLabel={t('saving')}>
            {submit}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('cancel')}
          </Button>
        </div>
      </form>
    </>
  );
}

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

export function MoneyInput({
  id,
  value,
  onChange,
  currency,
  signed,
  prefilled,
  required = true,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  currency: string;
  signed?: boolean;
  prefilled?: string;
  required?: boolean;
}) {
  return (
    <DecimalInput
      id={id}
      value={value}
      onChange={onChange}
      rule={amountRule(currency, signed)}
      prefilled={prefilled}
      placeholder="0,00"
      required={required}
    />
  );
}
