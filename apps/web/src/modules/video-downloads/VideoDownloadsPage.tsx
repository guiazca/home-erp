import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../lib/format';
import { Button, EmptyState, ErrorAlert, QueryState, SelectField, TextField } from '../../ui';
import type { Me } from '../../lib/api';
import { formatBytes } from '../../platform/pages/backup-display';
import { enqueueDownloadJob, listDownloadJobs, type DownloadJobView } from './api';
import { JobActions } from './JobActions';
import { queryKeys } from '../../lib/query-keys';

const FORMATS = ['best', 'p720', 'audio'] as const;
/** Enquanto algo está em fila ou a descarregar, a lista atualiza-se sozinha. */
const ACTIVE_REFRESH_MS = 3_000;

/**
 * Pedidos de descarregamento: um endereço de vídeo, o formato, e a lista com o estado de cada um.
 * Nenhuma regra de fonte ou de direitos vive aqui.
 * Quem só lê vê a lista, sem o formulário nem as ações que alteram: o servidor recusa-lhas.
 */
export function VideoDownloadsPage({ me }: { me: Me }) {
  const { t } = useTranslation('videoDownloads');
  const queryClient = useQueryClient();
  const [sourceUrl, setSourceUrl] = useState('');
  const [formatId, setFormatId] = useState<string>(FORMATS[0]);

  const jobs = useQuery({
    queryKey: queryKeys.videoDownloads.jobs(),
    queryFn: listDownloadJobs,
    refetchInterval: (query) =>
      query.state.data?.enabled && query.state.data.jobs.some((job) => job.state === 'queued' || job.state === 'running')
        ? ACTIVE_REFRESH_MS
        : false,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: queryKeys.videoDownloads.jobs() });

  const enqueue = useMutation({
    mutationFn: enqueueDownloadJob,
    onSuccess: () => {
      setSourceUrl('');
      invalidate();
    },
  });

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

      {jobs.data?.enabled === false && (
        <div className="alert alert--warning" role="status">
          {t('disabled')}
        </div>
      )}

      {!me.readOnly && jobs.data?.enabled !== false && (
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
        {({ jobs: list }) =>
          list.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <div className="card table-wrap table-wrap--reflow section-gap-sm">
              <table className="table--reflow" aria-label={t('listLabel')}>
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
                    <JobRow key={job.id} job={job} writable={!me.readOnly} />
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </QueryState>
    </>
  );
}

function JobRow({ job, writable }: { job: DownloadJobView; writable: boolean }) {
  const { t } = useTranslation('videoDownloads');
  const name = job.title ?? job.sourceUrl;
  return (
    <tr>
      <td className="cell-text">
        {name}
        {job.title !== null && (
          <div className="small">
            <a href={job.sourceUrl} target="_blank" rel="noreferrer">
              {t('openSource')}
            </a>
          </div>
        )}
      </td>
      <td data-label={t('columns.format')}>{t(`formats.${job.formatId}`, { defaultValue: job.formatId })}</td>
      <td data-label={t('columns.state')}>
        <JobStatus job={job} />
      </td>
      <td data-label={t('columns.requestedAt')}>{formatDateTime(job.createdAt)}</td>
      <td>
        <JobActions job={job} name={name} writable={writable} />
      </td>
    </tr>
  );
}

function JobStatus({ job }: { job: DownloadJobView }) {
  const { t } = useTranslation('videoDownloads');
  // eslint-disable-next-line no-restricted-syntax -- file size shown rounded, never money nor a quantity
  const size = formatBytes(Number(job.bytes));
  return (
    <>
      {t(`states.${job.state}`)}
      {job.state === 'running' && job.progress !== null && <span className="muted small"> {t('progress', { percent: job.progress })}</span>}
      {job.state === 'completed' && <div className="muted small">{job.hasFile ? size : t('fileMissing')}</div>}
      {job.state === 'failed' && job.failureReason !== null && (
        <div className="muted small">{t(`failures.${job.failureReason}`, { defaultValue: t('failures.other') })}</div>
      )}
    </>
  );
}
