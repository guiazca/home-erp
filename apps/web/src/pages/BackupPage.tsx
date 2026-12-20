import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  type BackupJob,
  type BackupSchedule,
  type BackupSet,
  type BackupStatus,
  type Me,
} from '../lib/api';
import { UnsavedChangesGuard } from '../ui';
import { canWrite } from '../lib/permissions';
import { BackupJobsHistory } from './BackupJobsHistory';
import { BackupRestoreForm } from './BackupRestoreForm';
import { BackupScheduleForm } from './BackupScheduleForm';
import { BackupSetsTable } from './BackupSetsTable';
import { acksShownFor, formatDateTime, JOB_KIND, JOB_STATUS, pad, problem } from './backup-display';

export { acksShownFor } from './backup-display';

/**
 * Configurações → Backup e Restauração.
 *
 * O ecrã não executa nada no servidor: fala com a API, que reencaminha para o
 * serviço auxiliar. A autorização (só o administrador da instância) é decidida
 * pela API; aqui só se apresenta o resultado.
 */
export function BackupPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  // Backup, verification and restore write on the server (ADR-0020). The server also requires the OWNER role
  // and the instance administrator (ADR-0035); here only the write access is shown.
  const writable = canWrite(me);
  const queryClient = useQueryClient();

  const status = useQuery<BackupStatus>({
    queryKey: ['backup-status'],
    queryFn: () => api.get<BackupStatus>('/backup/status'),
    retry: false,
    refetchInterval: (q) => (q.state.data?.running ? 1500 : 10_000),
  });
  const destinationId = status.data?.config.destinationId;
  const sets = useQuery<BackupSet[]>({
    queryKey: ['backup-sets', destinationId],
    queryFn: () => api.get<BackupSet[]>('/backup/backups'),
    enabled: Boolean(status.data),
    refetchInterval: status.data?.running ? 3000 : false,
  });
  const jobs = useQuery<BackupJob[]>({
    queryKey: ['backup-jobs'],
    queryFn: () => api.get<BackupJob[]>('/backup/jobs'),
    enabled: Boolean(status.data),
    refetchInterval: status.data?.running ? 1500 : 15_000,
  });

  // A job that ends changes the lists: refresh them then, not only on a manual reload (UI-033).
  const isRunning = Boolean(status.data?.running);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !isRunning) {
      void queryClient.invalidateQueries({ queryKey: ['backup-sets'] });
      void queryClient.invalidateQueries({ queryKey: ['backup-jobs'] });
    }
    wasRunning.current = isRunning;
  }, [isRunning, queryClient]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['backup-status'] });
    void queryClient.invalidateQueries({ queryKey: ['backup-sets'] });
    void queryClient.invalidateQueries({ queryKey: ['backup-jobs'] });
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
      const shown = acksShownFor((sets.data ?? []).find((b) => b.name === name), st.appVersion);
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
    queryKey: ['backup-job', openJob],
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
  const toggleJob = (id: string) => setOpenJob(openJob === id ? null : id);

  if (status.isLoading) return <div className="empty">A carregar…</div>;

  if (status.isError) {
    const forbidden = status.error instanceof ApiError && status.error.status === 403;
    return (
      <>
        <PageHeader />
        <div className="card empty">
          <p>
            {forbidden
              ? 'Apenas o administrador da instância (o primeiro utilizador registado) pode gerir os backups.'
              : (problem(status.error) ?? 'Não foi possível contactar o serviço de backup.')}
          </p>
          {!forbidden && (
            <p className="small">
              Verifique se o contentor <strong>backup-agent</strong> está em execução (docs/operations/09-backup-e-restauracao.md).
            </p>
          )}
        </div>
      </>
    );
  }

  const st = status.data!;
  const shownAcks = acksShownFor(restoringSet, st.appVersion);
  const dest = st.destinations.find((d) => d.id === destId);
  const running = st.running;
  const needsAttention = jobs.data?.find((j) => j.status === 'needs_attention') ?? null;
  const lastGood = jobs.data?.find((j) => j.kind === 'backup' && j.status === 'succeeded') ?? null;
  const busy = Boolean(running) || runNow.isPending;

  return (
    <>
      <UnsavedChangesGuard dirty={pageDirty} />
      <PageHeader />

      {st.maintenance && (
        <div className="alert alert--error" role="alert">
          <strong>Sistema em manutenção — escritas bloqueadas ({st.maintenance.phase}).</strong>
          {needsAttention ? (
            <p style={{ margin: 'var(--space-2) 0' }}>
              {needsAttention.error} Siga o procedimento «Recuperação sem a API» em docs/operations/09-backup-e-restauracao.md
              (<code>deploy/scripts/recover.sh</code>): só um restauro que termine com sucesso retira o bloqueio.
            </p>
          ) : (
            <span> A operação está em curso.</span>
          )}
        </div>
      )}

      <div className="alert alert--warning" role="note">
        <strong>Um backup no mesmo servidor não chega.</strong> Se o disco falhar, perde a base de dados e os backups ao mesmo
        tempo. Copie regularmente a pasta de destino para outro disco ou outra máquina.
        {lastGood && <span> Último backup concluído: {formatDateTime(lastGood.finishedAt, locale)}.</span>}
      </div>

      {/* ---------------- Backup agora ---------------- */}
      <div className="card stack">
        <div className="spread">
          <div>
            <h2 style={{ margin: 0 }}>Backup agora</h2>
            <p className="muted small" style={{ margin: 0 }}>
              Base de dados + ficheiros importados, com verificação de integridade. A aplicação continua a funcionar.
            </p>
          </div>
          {writable && (
            <button disabled={busy || !dest?.ok} onClick={() => runNow.mutate()}>
              {busy ? 'A executar…' : 'Fazer backup agora'}
            </button>
          )}
        </div>
        {running && (
          <p className="small" role="status">
            <span className={`badge ${JOB_STATUS.running.badge}`}>Em curso</span> {JOB_KIND[running.kind]}
            {running.phase ? ` — ${running.phase}` : ''}
          </p>
        )}
        {problem(runNow.error) && <div className="alert alert--error" role="alert">{problem(runNow.error)}</div>}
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
      {(problem(verify.error) || problem(rehearse.error)) && (
        <div className="alert alert--error" role="alert">{problem(verify.error) ?? problem(rehearse.error)}</div>
      )}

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
          setRestoring={setRestoring}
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
  return (
    <>
    <div className="page-header">
      <h1>
        Configurações <span className="muted">›</span> Backup e restauração
      </h1>
    </div>
    <p className="small muted" style={{ marginTop: 0 }}>
      <Link to="/configuracoes/utilizadores">Utilizadores e registo →</Link>
    </p>
    </>
  );
}
