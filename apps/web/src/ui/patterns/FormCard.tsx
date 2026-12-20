import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorAlert } from '../feedback/messages';
import { Button } from '../primitives/Button';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';

export function FormCard({
  title,
  hint,
  submitLabel,
  pending,
  error,
  inlineFields,
  onSubmit,
  onCancel,
  actions,
  dirty = false,
  children,
  'data-testid': testId,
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
  /** Extra actions after the submit and cancel buttons, for example a secondary action of the form. */
  actions?: ReactNode;
  'data-testid'?: string;
}) {
  const { t } = useTranslation('common');
  const titleId = useId();
  return (
    <>
    <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card form-card"
      data-testid={testId}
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
          {submitLabel ?? t('save')}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {t('cancel')}
          </Button>
        )}
        {actions}
      </div>
    </form>
    </>
  );
}
