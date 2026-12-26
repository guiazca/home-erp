import type { Dispatch, SetStateAction } from 'react';
import type { BackupSet, BackupStatus } from '../../lib/api';
import { Button, ErrorAlert } from '../../ui';
import { Trans, useTranslation } from 'react-i18next';
import { acksShownFor } from './backup-display';

type AcksShown = ReturnType<typeof acksShownFor>;

type RestoreFormProps = {
  restoring: string;
  restoringSet: BackupSet | undefined;
  st: BackupStatus;
  shownAcks: AcksShown;
  confirm: string;
  setConfirm: Dispatch<SetStateAction<string>>;
  password: string;
  setPassword: Dispatch<SetStateAction<string>>;
  ackLegacy: boolean;
  setAckLegacy: Dispatch<SetStateAction<boolean>>;
  ackNewer: boolean;
  setAckNewer: Dispatch<SetStateAction<boolean>>;
  ackUnverified: boolean;
  setAckUnverified: Dispatch<SetStateAction<boolean>>;
  restore: { mutate: (name: string) => void; error: unknown; isPending: boolean };
  busy: boolean;
  onCancel: () => void;
};

/** Protocol token the API checks in the typed confirmation: data, not UI text, so it is not translated. */
const CONFIRM_PHRASE = 'RESTAURAR';

/** The restore confirmation: typed confirmation, password and the acknowledgements shown for this backup. */
export function BackupRestoreForm({
  restoring,
  restoringSet,
  st,
  shownAcks,
  confirm,
  setConfirm,
  password,
  setPassword,
  ackLegacy,
  setAckLegacy,
  ackNewer,
  setAckNewer,
  ackUnverified,
  setAckUnverified,
  restore,
  busy,
  onCancel,
}: RestoreFormProps) {
  const { t } = useTranslation('backup');
  const expected = `${CONFIRM_PHRASE} ${restoring}`;
  return (
    <form
      className="card stack"
      style={{ marginTop: 'var(--space-4)', borderColor: 'var(--color-negative)' }}
      onSubmit={(e) => {
        e.preventDefault();
        restore.mutate(restoring);
      }}
    >
      <h2 style={{ margin: 0 }} className="negative">
        {t('restore.title', { name: restoring })}
      </h2>
      <p style={{ margin: 0 }}>
        <Trans ns="backup" i18nKey="restore.warning" components={{ strong: <strong /> }} />
      </p>
      <ol className="small" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
        <li>{t('restore.step1')}</li>
        <li>{t('restore.step2')}</li>
        <li>{t('restore.step3')}</li>
        <li>{t('restore.step4')}</li>
      </ol>
      <p className="small" style={{ margin: 0 }}>
        <strong>{t('restore.accessLabel')}</strong>
        {t('restore.accessBody')}
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        <Trans ns="backup" i18nKey="restore.migrations" components={{ code: <code /> }} />
      </p>
      {shownAcks.unverified && (
        <div className="alert alert--warning" role="alert">
          <p className="small" style={{ margin: 0 }}>
            <strong>{t('restore.unverifiedTitle')}</strong>{' '}
            {t('restore.unverifiedBody', {
              backupVersion: restoringSet?.appVersion ?? t('restore.noVersion'),
              installed: st.appVersion,
            })}
          </p>
          <label className="small row" style={{ gap: 'var(--space-2)' }}>
            <input type="checkbox" checked={ackUnverified} onChange={(e) => setAckUnverified(e.target.checked)} />
            {t('restore.unverifiedAck')}
          </label>
        </div>
      )}
      {shownAcks.legacy && (
        <label className="small row" style={{ gap: 'var(--space-2)' }}>
          <input type="checkbox" checked={ackLegacy} onChange={(e) => setAckLegacy(e.target.checked)} />
          {t('restore.legacyAck')}
        </label>
      )}
      {shownAcks.newer && (
        <label className="small row" style={{ gap: 'var(--space-2)' }}>
          <input type="checkbox" checked={ackNewer} onChange={(e) => setAckNewer(e.target.checked)} />
          {t('restore.newerAck', { backupVersion: restoringSet?.appVersion, installed: st.appVersion })}
        </label>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="rs-confirm">
            {t('restore.typeLabel')} <code>{expected}</code>
          </label>
          <input id="rs-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" required />
        </div>
        <div className="field">
          <label htmlFor="rs-pass">{t('restore.passwordLabel')}</label>
          <input
            id="rs-pass"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
      </div>
      <ErrorAlert error={restore.error} />
      <div className="row">
        <Button
          type="submit"
          style={{ background: 'var(--color-negative)' }}
          // Every acknowledgement shown for this backup is required, not only the unverified-version one (WEB-13-08).
          disabled={
            confirm !== expected ||
            !password ||
            (shownAcks.legacy && !ackLegacy) ||
            (shownAcks.newer && !ackNewer) ||
            (shownAcks.unverified && !ackUnverified) ||
            busy
          }
          busy={restore.isPending}
          busyLabel={t('restore.submitting')}
        >
          {t('restore.submit')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('restore.cancel')}
        </Button>
      </div>
    </form>
  );
}
