import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, ErrorAlert } from '../../ui';
import { removeTrackedItem, retryStore, setItemStatus, type TrackedItemView } from './api';
import { queryKeys } from '../../lib/query-keys';

/** Motivos que uma recusa da loja deixa no produto. */
const STORE_REFUSALS = ['blocked', 'challenge'];

/** Pausar, retomar, voltar a tentar uma loja que recusou e remover. Só o proprietário remove. */
export function ItemActions({ item, name, canRemove }: { item: TrackedItemView; name: string; canRemove: boolean }) {
  const { t } = useTranslation('priceTracking');
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const paused = item.status === 'PAUSED';
  const refused = item.lastFailureReason !== null && STORE_REFUSALS.includes(item.lastFailureReason);

  // Also on failure: another person may have changed or removed the product meanwhile.
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.priceTracking.all });
  const status = useMutation({ mutationFn: () => setItemStatus(item.id, paused ? 'ACTIVE' : 'PAUSED'), onSettled: refresh });
  const retry = useMutation({ mutationFn: () => retryStore(item.id), onSettled: refresh });
  const remove = useMutation({
    mutationFn: () => removeTrackedItem(item.id),
    onSettled: () => {
      setRemoving(false);
      return refresh();
    },
  });
  const busy = status.isPending || retry.isPending || remove.isPending;

  return (
    <>
      {refused && !paused && (
        <>
          <Button variant="secondary" disabled={busy} onClick={() => retry.mutate()} aria-label={t('actions.retryFor', { name })}>
            {t('actions.retry')}
          </Button>{' '}
        </>
      )}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => status.mutate()}
        aria-label={t(paused ? 'actions.resumeFor' : 'actions.pauseFor', { name })}
      >
        {t(paused ? 'actions.resume' : 'actions.pause')}
      </Button>{' '}
      {canRemove && (
        <Button variant="secondary" disabled={busy} onClick={() => setRemoving(true)} aria-label={t('actions.removeFor', { name })}>
          {t('actions.remove')}
        </Button>
      )}
      <ErrorAlert error={status.error ?? retry.error ?? remove.error} />
      {removing && (
        <ConfirmDialog
          title={t('remove.title', { name })}
          confirmLabel={t('remove.confirm')}
          danger
          busy={remove.isPending}
          onCancel={() => setRemoving(false)}
          onConfirm={() => remove.mutate()}
        >
          <p>{t('remove.body')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
