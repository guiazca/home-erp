import { Fragment } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { BackupJob } from '../../lib/api';
import { Button, ErrorAlert, QueryState } from '../../ui';
import { formatBytes, formatDateTime, JOB_STATUS_BADGE } from './backup-display';

type JobsHistoryProps = {
  jobs: UseQueryResult<BackupJob[], Error>;
  jobDetail: UseQueryResult<BackupJob, Error>;
  locale: string;
  damagedSets: Set<string>;
  openJob: string | null;
  onToggleJob: (id: string) => void;
};

/** The operations already done, and the log of the one opened. */
export function BackupJobsHistory({ jobs, jobDetail, locale, damagedSets, openJob, onToggleJob }: JobsHistoryProps) {
  const { t } = useTranslation('backup');
  return (
    <>
      <h2 style={{ marginTop: 'var(--space-6)' }}>{t('jobs.title')}</h2>
      {!jobs.data ? (
        <QueryState query={jobs}>{() => null}</QueryState>
      ) : jobs.data.length === 0 ? (
        <div className="card empty">
          <p>{t('jobs.empty')}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('jobs.start')}</th>
                <th>{t('jobs.operation')}</th>
                <th>{t('jobs.result')}</th>
                <th className="num">{t('jobs.size')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(jobs.data ?? []).map((j) => (
                <Fragment key={j.id}>
                  <tr>
                    <td>{formatDateTime(j.startedAt, locale)}</td>
                    <td>
                      {t(`jobKind.${j.kind}`)}
                      {j.trigger === 'schedule' && <span className="small muted">{t('jobs.scheduled')}</span>}
                      {j.backupName && <div className="small muted">{j.backupName}</div>}
                      {j.backupName && damagedSets.has(j.backupName) && (
                        <span className="badge badge--negative">{t('jobs.incompleteSet')}</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${JOB_STATUS_BADGE[j.status]}`}>{t(`jobStatus.${j.status}`)}</span>
                      {j.error && <div className="small negative">{t('jobs.failedDetail')}</div>}
                    </td>
                    <td className="num">{formatBytes(j.sizeBytes)}</td>
                    <td>
                      <Button variant="secondary" onClick={() => onToggleJob(j.id)}>
                        {openJob === j.id ? t('jobs.closeLog') : t('jobs.viewLog')}
                      </Button>
                    </td>
                  </tr>
                  {openJob === j.id && (
                    <tr>
                      <td colSpan={5}>
                        <ErrorAlert error={jobDetail.error} />
                        {(jobDetail.data || !jobDetail.isError) && (
                          <pre
                            className="small"
                            style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 320, overflow: 'auto' }}
                          >
                            {jobDetail.data?.log || (jobDetail.isLoading ? t('jobs.loadingLog') : t('jobs.noLog'))}
                          </pre>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
