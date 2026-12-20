import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { type BackupSet } from '../lib/api';
import { Button, QueryState } from '../ui';
import { formatBytes, formatDateTime } from './backup-display';

type SetsTableProps = {
  sets: UseQueryResult<BackupSet[], Error>;
  locale: string;
  writable: boolean;
  busy: boolean;
  verify: { mutate: (name: string) => void };
  rehearse: { mutate: (name: string) => void };
  onRestore: (name: string) => void;
};

/** The backups kept at the destination, with their state and the actions on each. */
export function BackupSetsTable({ sets, locale, writable, busy, verify, rehearse, onRestore }: SetsTableProps) {
  const { t } = useTranslation('backup');
  return (
    <>
      <h2 style={{ marginTop: 'var(--space-6)' }}>{t('sets.title')}</h2>
      {!sets.data ? (
        <QueryState query={sets}>{() => null}</QueryState>
      ) : sets.data.length === 0 ? (
        <div className="card empty">
          <p>{t('sets.empty')}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('sets.date')}</th>
                <th>{t('sets.type')}</th>
                <th className="num">{t('sets.size')}</th>
                <th>{t('sets.verification')}</th>
                <th>{t('sets.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {(sets.data ?? []).map((b) => (
                <tr key={b.name}>
                  <td>
                    {formatDateTime(b.createdAt, locale)}
                    <div className="small muted">{b.name}</div>
                  </td>
                  <td>
                    {b.kind === 'prerestore' ? (
                      <span className="badge badge--info">{t('sets.prerestore')}</span>
                    ) : (
                      <span className="badge badge--neutral">{t('sets.backup')}</span>
                    )}
                    {b.legacy && <div className="small muted">{t('sets.legacy')}</div>}
                    {b.retentionCandidate && <div className="small muted">{t('sets.retentionCandidate')}</div>}
                  </td>
                  <td className="num">{formatBytes(b.sizeBytes)}</td>
                  <td>
                    {b.originalsDamaged > 0 ? (
                      <>
                        <span className="badge badge--negative">{t('sets.incompleteNotRestorable')}</span>
                        <div className="small muted">
                          {b.originalsDamaged === 1
                            ? t('sets.damagedOne')
                            : t('sets.damagedMany', { count: b.originalsDamaged })}
                          {t('sets.damagedSuffix')}
                        </div>
                      </>
                    ) : !b.complete ? (
                      <span className="badge badge--negative">{t('sets.incomplete')}</span>
                    ) : b.lastVerify ? (
                      <span className={`badge ${b.lastVerify.ok ? 'badge--positive' : 'badge--negative'}`}>
                        {b.lastVerify.ok ? t('sets.intact') : t('sets.corrupted')}
                      </span>
                    ) : (
                      <span className="muted small">{t('sets.unverified')}</span>
                    )}
                  </td>
                  <td>
                    <div className="row">
                      {writable && (
                        <>
                          <Button variant="secondary" disabled={busy} onClick={() => verify.mutate(b.name)}>
                            {t('sets.verify')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => rehearse.mutate(b.name)}
                            title={t('sets.rehearseTitle')}
                          >
                            {t('sets.rehearse')}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy || !b.complete || b.originalsDamaged > 0}
                            onClick={() => onRestore(b.name)}
                          >
                            {t('sets.restore')}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
