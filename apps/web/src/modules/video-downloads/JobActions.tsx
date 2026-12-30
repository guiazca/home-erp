import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, ErrorAlert } from '../../ui';
import { cancelDownloadJob, downloadFileUrl, removeDownloadJob, retryDownloadJob, type DownloadJobView } from './api';
import { queryKeys } from '../../lib/query-keys';

/** Guardar o ficheiro, cancelar, repetir e remover, conforme o estado. Quem só lê pode apenas guardar. */
export function JobActions({ job, name, writable }: { job: DownloadJobView; name: string; writable: boolean }) {
  const { t } = useTranslation('videoDownloads');
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const active = job.state === 'queued' || job.state === 'running';

  // Also on failure: the download may have changed state meanwhile, and the list would keep offering the old action.
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.videoDownloads.jobs() });
  const cancel = useMutation({ mutationFn: () => cancelDownloadJob(job.id), onSettled: refresh });
  const retry = useMutation({ mutationFn: () => retryDownloadJob(job.id), onSettled: refresh });
  const remove = useMutation({
    mutationFn: () => removeDownloadJob(job.id),
    onSettled: () => {
      setRemoving(false);
      return refresh();
    },
  });
  const busy = cancel.isPending || retry.isPending || remove.isPending;

  return (
    <>
      {job.hasFile && (
        <>
          <a className="button" href={downloadFileUrl(job.id)} download aria-label={t('actions.saveFor', { name })}>
            {t('actions.save')}
          </a>{' '}
        </>
      )}
      {writable && active && (
        <Button variant="secondary" disabled={busy} onClick={() => cancel.mutate()} aria-label={t('actions.cancelFor', { name })}>
          {t('actions.cancel')}
        </Button>
      )}
      {writable && (job.state === 'failed' || job.state === 'cancelled') && (
        <>
          <Button variant="secondary" disabled={busy} onClick={() => retry.mutate()} aria-label={t('actions.retryFor', { name })}>
            {t('actions.retry')}
          </Button>{' '}
        </>
      )}
      {writable && !active && (
        <Button variant="secondary" disabled={busy} onClick={() => setRemoving(true)} aria-label={t('actions.removeFor', { name })}>
          {t('actions.remove')}
        </Button>
      )}
      <ErrorAlert error={cancel.error ?? retry.error ?? remove.error} />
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
