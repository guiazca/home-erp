import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../lib/format';
import { Button, EmptyState, ErrorAlert, QueryState, SelectField, TextField } from '../../ui';
import type { Me } from '../../lib/api';
import { cancelDownloadJob, enqueueDownloadJob, listDownloadJobs, retryDownloadJob, type DownloadJobView } from './api';

const FORMATS = ['best', 'audio'] as const;

/**
 * Pedidos de descarregamento: um endereço de vídeo, o formato, e a lista com o estado de cada um.
 * Só se cancela o que ainda está em fila. Nenhuma regra de fonte ou de direitos vive aqui.
 * Quem só lê vê a lista, sem o formulário nem o cancelamento: o servidor recusa-lhe os dois.
 */
export function VideoDownloadsPage({ me }: { me: Me }) {
  const { t } = useTranslation('videoDownloads');
  const queryClient = useQueryClient();
  const [sourceUrl, setSourceUrl] = useState('');
  const [formatId, setFormatId] = useState<string>(FORMATS[0]);

  const jobs = useQuery({ queryKey: ['video-downloads', 'jobs'], queryFn: listDownloadJobs });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['video-downloads', 'jobs'] });

  const enqueue = useMutation({
    mutationFn: enqueueDownloadJob,
    onSuccess: () => {
      setSourceUrl('');
      invalidate();
    },
  });

  // Also on failure: the download may have left the queue meanwhile, and the list would keep offering to cancel it.
  const cancel = useMutation({ mutationFn: cancelDownloadJob, onSettled: invalidate });

  const retry = useMutation({ mutationFn: retryDownloadJob, onSettled: invalidate });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    enqueue.mutate({ sourceUrl: sourceUrl.trim(), formatId });
  };

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>

      {!me.readOnly && (
        <form className="card section-gap-sm" onSubmit={submit}>
          <TextField label={t('form.sourceUrl')} type="url" required value={sourceUrl} onChange={setSourceUrl} />
          <SelectField label={t('form.format')} value={formatId} onChange={setFormatId}>
            {FORMATS.map((format) => (
              <option key={format} value={format}>
                {t(`formats.${format}`)}
              </option>
            ))}
          </SelectField>
          <Button type="submit" busy={enqueue.isPending} busyLabel={t('form.submitting')}>
            {t('form.submit')}
          </Button>
          <ErrorAlert error={enqueue.error} />
        </form>
      )}

      <QueryState query={jobs}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <div className="card table-wrap section-gap-sm">
              <table aria-label={t('listLabel')}>
                <thead>
                  <tr>
                    <th scope="col">{t('columns.source')}</th>
                    <th scope="col">{t('columns.format')}</th>
                    <th scope="col">{t('columns.state')}</th>
                    <th scope="col">{t('columns.requestedAt')}</th>
                    <th scope="col">
                      <span className="visually-hidden">{t('columns.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((job) => (
                    <JobRow
                      key={job.id}
                      job={job}
                      writable={!me.readOnly}
                      onCancel={() => cancel.mutate(job.id)}
                      onRetry={() => retry.mutate(job.id)}
                      busy={cancel.isPending || retry.isPending}
                    />
                  ))}
                </tbody>
              </table>
              <ErrorAlert error={cancel.error} />
              <ErrorAlert error={retry.error} />
            </div>
          )
        }
      </QueryState>
    </>
  );
}

function JobRow({
  job,
  writable,
  onCancel,
  onRetry,
  busy,
}: {
  job: DownloadJobView;
  writable: boolean;
  onCancel: () => void;
  onRetry: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation('videoDownloads');
  return (
    <tr>
      <td>{job.sourceUrl}</td>
      <td>{t(`formats.${job.formatId}`, { defaultValue: job.formatId })}</td>
      <td>
        {t(`states.${job.state}`)}
        {job.state === 'running' && job.progress !== null && (
          <span className="muted small"> {t('progress', { percent: job.progress })}</span>
        )}
      </td>
      <td>{formatDateTime(job.createdAt)}</td>
      <td>
        {writable && job.state === 'queued' && (
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {t('actions.cancel')}
          </Button>
        )}
        {writable && (job.state === 'failed' || job.state === 'cancelled') && (
          <Button variant="secondary" disabled={busy} onClick={onRetry}>
            {t('actions.retry')}
          </Button>
        )}
      </td>
    </tr>
  );
}
