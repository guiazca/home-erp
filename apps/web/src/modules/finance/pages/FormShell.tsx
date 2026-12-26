import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { NetworkError } from '../../../lib/api';
import { useFocusErrorAlert } from '../../../lib/focus-error';
import { Button, UnsavedChangesGuard, problemMessage } from '../../../ui';

export function FormShell({
  title,
  hint,
  children,
  onSubmit,
  pending,
  error,
  networkMessage,
  status,
  dirty = false,
  focusOnMount = false,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  onSubmit: () => void;
  pending: boolean;
  /** The failure of the request, as thrown: a lost connection has its own message too. */
  error: unknown;
  /** Said instead of the generic text when no answer came, for a write that must be checked before retrying. */
  networkMessage?: string;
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
  // A request with no answer keeps the client's own words about the connection.
  const message = error instanceof NetworkError ? (networkMessage ?? error.message) : problemMessage(error);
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
        {message && (
          <div className="alert alert--error" role="alert">
            <strong>{t('errorPrefix')}</strong> {message}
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
