import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type BackupJob, type BackupSchedule, type BackupSet, type BackupStatus, type Me } from '../../lib/api';
import { Alert, Button, ErrorAlert, problemMessage, UnsavedChangesGuard } from '../../ui';
import { canWrite } from '../../lib/permissions';
import { BackupJobsHistory } from './BackupJobsHistory';
import { BackupRestoreForm } from './BackupRestoreForm';
import { BackupScheduleForm } from './BackupScheduleForm';
import { BackupSetsTable } from './BackupSetsTable';
import { acksShownFor, formatDateTime, JOB_STATUS_BADGE, pad } from './backup-display';
import { queryKeys } from '../../lib/query-keys';

export { acksShownFor } from './backup-display';

/**
 * Configurações → Backup e Restauração.
 *
 * O ecrã não executa nada no servidor: fala com a API, que reencaminha para o
 * serviço auxiliar. A autorização (só o administrador da instância) é decidida
 * pela API; aqui só se apresenta o resultado.
 */
export function BackupPage({ me }: { me: Me }) {
  const { t } = useTranslation('backup');
  const locale = me.household.locale;
  // Backup, verification and restore write on the server (ADR-0020). The server also requires the OWNER role
  // and the instance administrator (ADR-0035); here only the write access is shown.
  const writable = canWrite(me);
  const queryClient = useQueryClient();

  const status = useQuery<BackupStatus>({
    queryKey: queryKeys.backupStatus.all,
    queryFn: () => api.get<BackupStatus>('/backup/status'),
    retry: false,
    refetchInterval: (q) => (q.state.data?.running ? 1500 : 10_000),
  });
  const destinationId = status.data?.config.destinationId;
  const sets = useQuery<BackupSet[]>({
    queryKey: queryKeys.backupSets.list(destinationId),
    queryFn: () => api.get<BackupSet[]>('/backup/backups'),
    enabled: Boolean(status.data),
    refetchInterval: status.data?.running ? 3000 : false,
  });
  const jobs = useQuery<BackupJob[]>({
    queryKey: queryKeys.backupJobs.all,
    queryFn: () => api.get<BackupJob[]>('/backup/jobs'),
    enabled: Boolean(status.data),
    refetchInterval: status.data?.running ? 1500 : 15_000,
  });

  // A job that ends changes the lists: refresh them then, not only on a manual reload (UI-033).
  const isRunning = Boolean(status.data?.running);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !isRunning) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.backupSets.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.backupJobs.all });
    }
    wasRunning.current = isRunning;
  }, [isRunning, queryClient]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.backupStatus.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.backupSets.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.backupJobs.all });
  };

  // --- Configuração ---------------------------------------------------------
  const [destId, setDestId] = useState('');
  const [kind, setKind] = useState<BackupSchedule['kind']>('off');
  const [time, setTime] = useState('03:00');
  const [weekday, setWeekday] = useState(0);
  const [keepLast, setKeepLast] = useState('14');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const c = status.data?.config;
    if (!c || dirty) return;
    setDestId(c.destinationId);
    setKind(c.schedule.kind);
    setTime(`${pad(c.schedule.hour)}:${pad(c.schedule.minute)}`);
    setWeekday(c.schedule.weekday);
    setKeepLast(String(c.retention.keepLast));
  }, [status.data?.config, dirty]);

  const save = useMutation({
    mutationFn: () => {
      const [h, m] = time.split(':').map(Number);
      return api.put('/backup/config', {
        destinationId: destId,
        schedule: { kind, hour: h ?? 3, minute: m ?? 0, weekday },
        // eslint-disable-next-line no-restricted-syntax -- número de cópias a manter, não é montante
        retention: { keepLast: Number(keepLast) },
      });
    },
    onSuccess: () => {
      setDirty(false);
      refresh();
    },
  });

  const runNow = useMutation({ mutationFn: () => api.post('/backup/backups'), onSuccess: refresh });
  const verify = useMutation({ mutationFn: (name: string) => api.post(`/backup/backups/${name}/verify`, {}), onSuccess: refresh });
  const rehearse = useMutation({ mutationFn: (name: string) => api.post(`/backup/backups/${name}/rehearse`, {}), onSuccess: refresh });

  // --- Restauro ---------------------------------------------------------------
  const [restoring, setRestoring] = useState<string | null>(null);
  const [confirm, setConfirm] = useState('');
  const [password, setPassword] = useState('');
  const [ackLegacy, setAckLegacy] = useState(false);
  const [ackNewer, setAckNewer] = useState(false);
  const [ackUnverified, setAckUnverified] = useState(false);
  // Uma confirmação vale só para o backup para que foi dada: muda-se o backup, ela cai.
  useEffect(() => {
    setAckLegacy(false);
    setAckNewer(false);
    setAckUnverified(false);
  }, [restoring]);
  const restore = useMutation({
    mutationFn: (name: string) => {
      // O estado do sistema atualiza-se em segundo plano: só se envia a confirmação que o backup
      // selecionado mostra agora. Uma caixa escondida não confirma nada.
      const shown = acksShownFor(
        (sets.data ?? []).find((b) => b.name === name),
        st.appVersion,
      );
      return api.post(`/backup/backups/${name}/restore`, {
        confirm,
        password,
        acknowledge: [
          shown.legacy && ackLegacy ? 'legacy' : null,
          shown.newer && ackNewer ? 'newer-version' : null,
          shown.unverified && ackUnverified ? 'unverified-version' : null,
        ].filter(Boolean),
      });
    },
    onSuccess: () => {
      setRestoring(null);
      setConfirm('');
      setPassword('');
      setAckLegacy(false);
      setAckNewer(false);
      setAckUnverified(false);
      refresh();
    },
  });
  const restoringSet = (sets.data ?? []).find((b) => b.name === restoring);
  const damagedSets = new Set((sets.data ?? []).filter((b) => b.originalsDamaged > 0).map((b) => b.name));
  const [openJob, setOpenJob] = useState<string | null>(null);
  const jobDetail = useQuery<BackupJob>({
    queryKey: queryKeys.backupJob.one(openJob),
    queryFn: () => api.get<BackupJob>(`/backup/jobs/${openJob}`),
    enabled: Boolean(openJob),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 1500 : false),
  });

  // Unsaved: the schedule that is being edited, or a restore that is being confirmed.
  const restoreDirty = confirm !== '' || password !== '' || ackLegacy || ackNewer || ackUnverified;
  const pageDirty = dirty || restoreDirty;

  const toggleRestore = (name: string) => {
    setRestoring(restoring === name ? null : name);
    setConfirm('');
    setPassword('');
    setAckLegacy(false);
    setAckNewer(false);
  };
  // Cancelling discards what was typed: the page is no longer dirty and the password does not stay in memory.
  const cancelRestore = () => {
    setRestoring(null);
    setConfirm('');
    setPassword('');
    setAckLegacy(false);
    setAckNewer(false);
    setAckUnverified(false);
  };
  const toggleJob = (id: string) => setOpenJob(openJob === id ? null : id);

  if (status.isLoading) return <div className="empty">{t('loading')}</div>;

  if (status.isError) {
    const forbidden = status.error instanceof ApiError && status.error.status === 403;
    return (
      <>
        <PageHeader />
        <div className="card empty">
          <p>{forbidden ? t('forbidden') : (problemMessage(status.error) ?? t('unreachable'))}</p>
          {!forbidden && (
            <p className="small">
              {t('containerHint', {
                container: 'backup-agent',
                doc: 'docs/operations/09-backup-e-restauracao.md',
              })}
            </p>
          )}
        </div>
      </>
    );
  }

  const st = status.data!;
  const shownAcks = acksShownFor(restoringSet, st.appVersion);
  // The form's destination is not saved yet: the backup runs on the saved one, so the button follows that.
  const dest = st.destinations.find((d) => d.id === destId);
  const savedDest = st.destinations.find((d) => d.id === st.config.destinationId);
  const running = st.running;
  const needsAttention = jobs.data?.find((j) => j.status === 'needs_attention') ?? null;
  const lastGood = jobs.data?.find((j) => j.kind === 'backup' && j.status === 'succeeded') ?? null;
  const busy = Boolean(running) || runNow.isPending || verify.isPending || rehearse.isPending;

  return (
    <>
      <UnsavedChangesGuard dirty={pageDirty} />
      <PageHeader />

      {st.maintenance && (
        <Alert>
          <strong>{t('maintenance.title', { phase: st.maintenance.phase })}</strong>
          {needsAttention ? (
            <p style={{ margin: 'var(--space-2) 0' }}>
              <Trans
                ns="backup"
                i18nKey="maintenance.recovery"
                values={{ doc: 'docs/operations/09-backup-e-restauracao.md' }}
                components={{ code: <code /> }}
              />
            </p>
          ) : (
            <span>{t('maintenance.inProgress')}</span>
          )}
        </Alert>
      )}

      <div className="alert alert--warning" role="note">
        <strong>{t('warning.title')}</strong> {t('warning.body')}
        {lastGood && <span>{t('warning.lastGood', { date: formatDateTime(lastGood.finishedAt, locale) })}</span>}
      </div>

      {/* ---------------- Backup agora ---------------- */}
      <div className="card stack">
        <div className="spread">
          <div>
            <h2 style={{ margin: 0 }}>{t('now.title')}</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {t('now.description')}
            </p>
          </div>
          {writable && (
            <Button disabled={busy || !savedDest?.ok} busy={busy} busyLabel={t('now.running')} onClick={() => runNow.mutate()}>
              {t('now.action')}
            </Button>
          )}
        </div>
        {running && (
          <p className="small" role="status">
            <span className={`badge ${JOB_STATUS_BADGE.running}`}>{t('now.inProgress')}</span>{' '}
            {running.phase ? t('now.progress', { kind: t(`jobKind.${running.kind}`), phase: running.phase }) : t(`jobKind.${running.kind}`)}
          </p>
        )}
        <ErrorAlert error={runNow.error} />
      </div>

      {/* ---------------- Destino e agendamento ---------------- */}
      {writable && (
        <BackupScheduleForm
          st={st}
          dest={dest}
          locale={locale}
          destId={destId}
          setDestId={setDestId}
          kind={kind}
          setKind={setKind}
          weekday={weekday}
          setWeekday={setWeekday}
          time={time}
          setTime={setTime}
          keepLast={keepLast}
          setKeepLast={setKeepLast}
          dirty={dirty}
          setDirty={setDirty}
          save={save}
        />
      )}

      {/* ---------------- Backups existentes ---------------- */}
      <BackupSetsTable
        sets={sets}
        locale={locale}
        writable={writable}
        busy={busy}
        verify={verify}
        rehearse={rehearse}
        onRestore={toggleRestore}
      />
      <ErrorAlert error={verify.error} />
      <ErrorAlert error={rehearse.error} />

      {restoring && writable && (
        <BackupRestoreForm
          restoring={restoring}
          restoringSet={restoringSet}
          st={st}
          shownAcks={shownAcks}
          confirm={confirm}
          setConfirm={setConfirm}
          password={password}
          setPassword={setPassword}
          ackLegacy={ackLegacy}
          setAckLegacy={setAckLegacy}
          ackNewer={ackNewer}
          setAckNewer={setAckNewer}
          ackUnverified={ackUnverified}
          setAckUnverified={setAckUnverified}
          restore={restore}
          busy={busy}
          onCancel={cancelRestore}
        />
      )}

      {/* ---------------- Histórico ---------------- */}
      <BackupJobsHistory
        jobs={jobs}
        jobDetail={jobDetail}
        locale={locale}
        damagedSets={damagedSets}
        openJob={openJob}
        onToggleJob={toggleJob}
      />
    </>
  );
}

function PageHeader() {
  const { t } = useTranslation('backup');
  return (
    <>
      <div className="page-header">
        <h1>
          {t('breadcrumbRoot')} <span className="muted">›</span> {t('title')}
        </h1>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        <Link to="/configuracoes/utilizadores">{t('usersLink')}</Link>
      </p>
    </>
  );
}
