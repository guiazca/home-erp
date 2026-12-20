import { Fragment } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { BackupJob } from '../lib/api';
import { ErrorAlert, QueryState } from '../ui';
import { formatBytes, formatDateTime, JOB_KIND, JOB_STATUS } from './backup-display';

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
  return (
    <>
      <h2 style={{ marginTop: 'var(--space-6)' }}>Histórico de operações</h2>
      {!jobs.data ? (
        <QueryState query={jobs}>{() => null}</QueryState>
      ) : jobs.data.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há operações registadas.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Início</th>
                <th>Operação</th>
                <th>Resultado</th>
                <th className="num">Tamanho</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(jobs.data ?? []).map((j) => (
                <Fragment key={j.id}>
                  <tr>
                    <td>{formatDateTime(j.startedAt, locale)}</td>
                    <td>
                      {JOB_KIND[j.kind]}
                      {j.trigger === 'schedule' && <span className="small muted"> (agendado)</span>}
                      {j.backupName && <div className="small muted">{j.backupName}</div>}
                      {j.backupName && damagedSets.has(j.backupName) && <span className="badge badge--negative">Conjunto incompleto: não restaurável</span>}
                    </td>
                    <td>
                      <span className={`badge ${JOB_STATUS[j.status].badge}`}>{JOB_STATUS[j.status].label}</span>
                      {j.error && <div className="small negative">{j.error}</div>}
                    </td>
                    <td className="num">{formatBytes(j.sizeBytes)}</td>
                    <td>
                      <button className="secondary" onClick={() => onToggleJob(j.id)}>
                        {openJob === j.id ? 'Fechar registo' : 'Ver registo'}
                      </button>
                    </td>
                  </tr>
                  {openJob === j.id && (
                    <tr>
                      <td colSpan={5}>
                        <ErrorAlert error={jobDetail.error} />
                        {(jobDetail.data || !jobDetail.isError) && (
                          <pre className="small" style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 320, overflow: 'auto' }}>
                            {jobDetail.data?.log || (jobDetail.isLoading ? 'A carregar…' : 'Sem registo.')}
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
