import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker } from 'react-router-dom';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * Protects edits that have not been saved yet (UI-022).
 *
 * While `dirty` is true it asks before an in-app navigation, and the browser asks
 * before the tab is closed or reloaded. Place it inside the page that owns the form and set
 * `dirty` back to false after a successful save.
 *
 * It needs a data router (`createBrowserRouter`): `useBlocker` does not work with
 * `BrowserRouter` (ADR-0044). Logout and session expiry do not change the route,
 * so they are not blocked.
 */
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  const { t } = useTranslation('common');
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  if (blocker.state !== 'blocked') return null;

  return (
    <ConfirmDialog
      title={t('unsavedTitle')}
      confirmLabel={t('unsavedConfirm')}
      danger
      onConfirm={() => blocker.proceed()}
      onCancel={() => blocker.reset()}
    >
      <p>{t('unsavedBody')}</p>
    </ConfirmDialog>
  );
}

/**
 * True while any of `values` differs from what it was on the first render. Pass the
 * form's state (for example `[name, amount]`): the first render is the saved baseline.
 * A form that is reset after a successful save should be unmounted or keep its own baseline.
 */
export function useIsDirty(values: readonly unknown[]): boolean {
  const initial = useRef(values);
  return values.some((value, index) => !Object.is(value, initial.current[index]));
}
