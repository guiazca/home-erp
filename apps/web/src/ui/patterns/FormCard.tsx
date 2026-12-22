import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusErrorAlert } from '../../lib/focus-error';
import { ErrorAlert, problemMessage } from '../feedback/messages';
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
  focusOnMount = false,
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
  /** Extra actions after the submit and cancel buttons, for example a secondary action of the form. */
  actions?: ReactNode;
  /** Opened by the person from a trigger: the focus moves to the title, and back to the trigger when the form closes. */
  focusOnMount?: boolean;
}) {
  const { t } = useTranslation('common');
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Closing the form removes its focused button: the focus goes back to the trigger that opened it.
  useEffect(() => {
    if (!focusOnMount) return;
    const opener = document.activeElement as HTMLElement | null;
    heading.current?.focus();
    return () => opener?.focus?.();
  }, [focusOnMount]);
  useFocusErrorAlert(formRef, problemMessage(error, { inlineFields }), !!pending);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        ref={formRef}
        className="card form-card"

        aria-labelledby={titleId}
        onSubmit={(e) => {
          e.preventDefault();
          if (!pending) onSubmit();
        }}
      >
        <h2 id={titleId} ref={heading} tabIndex={focusOnMount ? -1 : undefined}>
          {title}
        </h2>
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
