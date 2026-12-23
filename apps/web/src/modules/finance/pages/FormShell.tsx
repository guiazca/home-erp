import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusErrorAlert } from '../../../lib/focus-error';
import { translateError } from '../../../lib/idempotency';
import { Button, UnsavedChangesGuard } from '../../../ui';

export function FormShell({
  title,
  hint,
  children,
  onSubmit,
  pending,
  error,
  status,
  dirty = false,
  focusOnMount = false,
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
  /** Opened by the person from a trigger: the focus moves to the title, and back to the trigger when the form closes. */
  focusOnMount?: boolean;
}) {
  const { t } = useTranslation('forms');
  const formRef = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Closing the form removes its focused button: the focus goes back to the trigger that opened it.
  useEffect(() => {
    if (!focusOnMount) return;
    const opener = document.activeElement as HTMLElement | null;
    heading.current?.focus();
    return () => opener?.focus?.();
  }, [focusOnMount]);
  const message = error ? translateError({ status: error.status, detail: error.detail, title: error.title }) : null;
  useFocusErrorAlert(formRef, message, pending);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        ref={formRef}
        className="card formulario-card"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <h2 ref={heading} tabIndex={focusOnMount ? -1 : undefined}>
          {title}
        </h2>
        {hint && <p className="small muted formulario-dica">{hint}</p>}
        {error && (
          <div className="alert alert--error" role="alert">
            <strong>{t('errorPrefix')}</strong> {translateError({ status: error.status, detail: error.detail, title: error.title })}
            {status === 'uncertain' && <p className="small formulario-incerto">{t('uncertainResult')}</p>}
          </div>
        )}
        {children}
        <Button type="submit" disabled={status === 'uncertain'} busy={pending}>
          {status === 'uncertain' ? t('uncertainButton') : t('save', { ns: 'common' })}
        </Button>
      </form>
    </>
  );
}
