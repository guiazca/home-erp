import { useCallback, useEffect, useState } from 'react';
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
      dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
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
 * Compares the form's state (for example `[name, amount]`) with what is saved. The first
 * render is the saved baseline; `markSaved` replaces it after a successful save, for a form
 * that stays mounted. Give it the values that were sent, in the same order, and not the ones
 * on screen: what the person changed while the request was on its way is still unsaved.
 */
export function useSavedBaseline(values: readonly unknown[]): { dirty: boolean; markSaved: (saved: readonly unknown[]) => void } {
  const [baseline, setBaseline] = useState<readonly unknown[]>(values);
  const markSaved = useCallback((saved: readonly unknown[]) => setBaseline(saved), []);
  return { dirty: values.some((value, index) => !Object.is(value, baseline[index])), markSaved };
}

/** Only the answer of `useSavedBaseline`, for a form that closes or goes back to its first values after a save. */
export function useIsDirty(values: readonly unknown[]): boolean {
  return useSavedBaseline(values).dirty;
}
