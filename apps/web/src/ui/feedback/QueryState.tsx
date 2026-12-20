import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '../primitives/Alert';
import { Loading } from './Loading';
import { StaleDataAlert, problemMessage } from './messages';

/** Loading and error states for one query; renders `children` only with data. */
export function QueryState<T>({
  query,
  children,
}: {
  query: { data: T | undefined; isError: boolean; error: unknown };
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation('common');
  // Cached data stays on screen, but a failed refresh must not pass for current data (#135).
  if (query.data !== undefined)
    return (
      <>
        {query.isError && <StaleDataAlert />}
        {children(query.data)}
      </>
    );
  // A failed read is always shown as an error, even when no error value came with it: an empty
  // result must never pass for "nothing here" (#134).
  if (query.isError) return <Alert>{problemMessage(query.error) ?? t('loadFailed')}</Alert>;
  return <Loading />;
}
