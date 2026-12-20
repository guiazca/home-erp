import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  type BackupJob,
  type BackupJobStatus,
  type BackupSchedule,
  type BackupSet,
  type BackupStatus,
  type Me,
} from '../lib/api';
import { ErrorAlert, QueryState, UnsavedChangesGuard } from '../ui';
import { canWrite } from '../lib/permissions';

const JOB_KIND: Record<BackupJob['kind'], string> = {
  backup: 'Backup',
  verify: 'Verificação',
  rehearse: 'Ensaio de restauro',
  restore: 'Restauro',
};

const JOB_STATUS: Record<BackupJobStatus, { label: string; badge: string }> = {
  running: { label: 'Em curso', badge: 'badge--info' },
  succeeded: { label: 'Concluído', badge: 'badge--positive' },
  failed: { label: 'Falhou', badge: 'badge--negative' },
  interrupted: { label: 'Interrompido', badge: 'badge--warning' },
  skipped: { label: 'Ignorado', badge: 'badge--neutral' },
  needs_attention: { label: 'Requer atenção', badge: 'badge--negative' },
};

const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

function formatBytes(n: number | null): string {
  if (n === null || n === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1).replace('.', ',')} ${units[i]}`;
}

function formatDateTime(iso: string | null, locale: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Expressão oficial de semver.org (2.0.0), igual à do serviço de backup. */
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/**
 * Confirmações que o restauro deste backup exige e mostra. Única fonte para o ecrã e para o envio,
 * para que nunca se envie uma confirmação que a caixa não mostra, nem se omita uma que é pedida.
 * Versões que não são SemVer não se comparam: exigem reconhecimento explícito (BKP-017).
 */
export function acksShownFor(set: Pick<BackupSet, 'legacy' | 'appVersion'> | undefined, installed: string) {
  if (!set) return { legacy: false, newer: false, unverified: false };
  if (set.legacy) return { legacy: true, newer: false, unverified: false };
  const comparable = SEMVER_RE.test(set.appVersion ?? '') && SEMVER_RE.test(installed);
  return { legacy: false, newer: comparable && set.appVersion !== installed, unverified: !comparable };
}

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

  const problem = (e: unknown) => (e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : e ? 'Erro inesperado.' : null);

  // Unsaved: the schedule that is being edited, or a restore that is being confirmed.
  const restoreDirty = confirm !== '' || password !== '' || ackLegacy || ackNewer || ackUnverified;
  const pageDirty = dirty || restoreDirty;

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
      <form
        className="card stack"
        style={{ marginTop: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        onChange={() => setDirty(true)}
      >
        <h2 style={{ margin: 0 }}>Destino, agendamento e retenção</h2>
        <div className="form-row">
          <div className="field">
            <label htmlFor="bk-dest">Destino no servidor</label>
            <select id="bk-dest" value={destId} onChange={(e) => setDestId(e.target.value)}>
              {st.destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id}
                  {d.ok ? '' : ' (indisponível)'}
                </option>
              ))}
            </select>
            <span className="small muted">
              Só os destinos autorizados na instalação (BACKUP_DESTINATIONS). Não se escrevem caminhos aqui.
            </span>
          </div>
          <div className="field">
            <label htmlFor="bk-kind">Backups automáticos</label>
            <select id="bk-kind" value={kind} onChange={(e) => setKind(e.target.value as BackupSchedule['kind'])}>
              <option value="off">Desligados</option>
              <option value="daily">Diários</option>
              <option value="weekly">Semanais</option>
            </select>
          </div>
          {kind === 'weekly' && (
            <div className="field">
              <label htmlFor="bk-weekday">Dia da semana</label>
              <select id="bk-weekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}
          {kind !== 'off' && (
            <div className="field">
              <label htmlFor="bk-time">Hora ({st.timezone})</label>
              <input id="bk-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </div>
          )}
          <div className="field">
            <label htmlFor="bk-keep">Retenção (backups a manter)</label>
            <input id="bk-keep" type="number" min={1} max={365} value={keepLast} onChange={(e) => setKeepLast(e.target.value)} required />
          </div>
        </div>
        {dest && (
          <p className="small muted" style={{ margin: 0 }}>
            {dest.ok ? (
              <>
                Destino utilizável
                {dest.freeBytes !== null && ` — ${formatBytes(dest.freeBytes)} livres de ${formatBytes(dest.totalBytes)}`}.
              </>
            ) : (
              <span className="negative">Destino indisponível: {dest.problem}</span>
            )}
          </p>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          {st.config.schedule.kind === 'off'
            ? 'Sem backups automáticos.'
            : `Próximo backup automático: ${formatDateTime(st.config.nextRun, locale)}. Corre no servidor, sem precisar de nenhum browser aberto.`}{' '}
          Os backups automáticos e manuais mais antigos que os {st.config.retention.keepLast} mais recentes são apagados depois de
          cada backup verificado, exceto o mais recente que passou um ensaio de restauro. Os backups de segurança pré-restauro
          e as pastas incompletas ou com data futura nunca são apagados automaticamente.
        </p>
        {problem(save.error) && <div className="alert alert--error" role="alert">{problem(save.error)}</div>}
        <div className="row">
          <button type="submit" disabled={save.isPending || !dirty}>
            {save.isPending ? 'A guardar…' : 'Guardar'}
          </button>
          {save.isSuccess && !dirty && <span className="small positive">Guardado.</span>}
        </div>
      </form>
      )}

      {/* ---------------- Backups existentes ---------------- */}
      <h2 style={{ marginTop: 'var(--space-6)' }}>Backups no destino</h2>
      {!sets.data ? (
        <QueryState query={sets}>{() => null}</QueryState>
      ) : sets.data.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há backups neste destino.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Tipo</th>
                <th className="num">Tamanho</th>
                <th>Verificação</th>
                <th>Ações</th>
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
                      <span className="badge badge--info">Segurança pré-restauro</span>
                    ) : (
                      <span className="badge badge--neutral">Backup</span>
                    )}
                    {b.legacy && <div className="small muted">Antigo: sem metadados de compatibilidade</div>}
                    {b.retentionCandidate && <div className="small muted">Será apagado pela retenção</div>}
                  </td>
                  <td className="num">{formatBytes(b.sizeBytes)}</td>
                  <td>
                    {b.originalsDamaged > 0 ? (
                      <>
                        <span className="badge badge--negative">Incompleto: não restaurável</span>
                        <div className="small muted">
                          {b.originalsDamaged === 1 ? '1 ficheiro original em falta ou alterado' : `${b.originalsDamaged} ficheiros originais em falta ou alterados`} quando foi feito. Guarda o que existia, mas não pode ser restaurado.
                        </div>
                      </>
                    ) : !b.complete ? (
                      <span className="badge badge--negative">Incompleto</span>
                    ) : b.lastVerify ? (
                      <span className={`badge ${b.lastVerify.ok ? 'badge--positive' : 'badge--negative'}`}>
                        {b.lastVerify.ok ? 'Íntegro' : 'Corrompido'}
                      </span>
                    ) : (
                      <span className="muted small">Por verificar</span>
                    )}
                  </td>
                  <td>
                    <div className="row">
                      {writable && (
                      <>
                      <button className="secondary" disabled={busy} onClick={() => verify.mutate(b.name)}>
                        Verificar
                      </button>
                      <button className="secondary" disabled={busy} onClick={() => rehearse.mutate(b.name)} title="Restaura para uma base temporária e confere os dados, sem tocar na produção">
                        Ensaiar restauro
                      </button>
                      <button
                        className="secondary"
                        disabled={busy || !b.complete || b.originalsDamaged > 0}
                        onClick={() => {
                          setRestoring(restoring === b.name ? null : b.name);
                          setConfirm('');
                          setPassword('');
                          setAckLegacy(false);
                          setAckNewer(false);
                        }}
                      >
                        Restaurar…
                      </button>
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
      {(problem(verify.error) || problem(rehearse.error)) && (
        <div className="alert alert--error" role="alert">{problem(verify.error) ?? problem(rehearse.error)}</div>
      )}

      {restoring && writable && (
        <form
          className="card stack"
          style={{ marginTop: 'var(--space-4)', borderColor: 'var(--color-negative)' }}
          onSubmit={(e) => {
            e.preventDefault();
            restore.mutate(restoring);
          }}
        >
          <h2 style={{ margin: 0 }} className="negative">
            Restaurar {restoring}
          </h2>
          <p style={{ margin: 0 }}>
            Isto <strong>substitui a base de dados e os ficheiros atuais</strong> pelo conteúdo deste backup. Tudo o que foi
            registado depois dele deixa de estar visível.
          </p>
          <ol className="small" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
            <li>O backup é verificado e restaurado primeiro num ambiente isolado.</li>
            <li>É criado um backup de segurança do estado atual (guardado, nunca apagado automaticamente).</li>
            <li>A aplicação fica em manutenção (todos os pedidos recusados) durante o restauro, que demora alguns minutos.</li>
            <li>A base e os ficheiros são trocados; se a verificação final falhar, o estado anterior é reposto.</li>
          </ol>
          <p className="small" style={{ margin: 0 }}>
            <strong>Acessos:</strong> mantêm-se as palavras-passe atuais, os acessos retirados continuam retirados, quem
            está em só leitura continua assim e o registo público fica fechado. O que não puder ser confirmado fica
            bloqueado até o rever em Família → Acessos. Todas as sessões terminam: terá de entrar de novo.
          </p>
          <p className="small muted" style={{ margin: 0 }}>
            Antes de restaurar, o ensaio isolado compara as migrations do backup com as da base atual. Um backup de esquema mais
            recente, divergente ou inconsistente é sempre recusado; um de esquema mais antigo só se restaura pelo procedimento de
            recuperação no anfitrião (<code>recover.sh --allow-older-schema</code>), porque o restauro não altera o esquema.
          </p>
          {shownAcks.unverified && (
            <div className="alert alert--warning" role="alert">
              <p className="small" style={{ margin: 0 }}>
                <strong>Não foi possível determinar a compatibilidade das versões.</strong> O backup foi criado pela versão «{restoringSet?.appVersion ?? 'não registada'}» e a instalada é «{st.appVersion}»; não são versões SemVer comparáveis. O esquema e as restantes verificações continuam a ser aplicados.
              </p>
              <label className="small row" style={{ gap: 'var(--space-2)' }}>
                <input type="checkbox" checked={ackUnverified} onChange={(e) => setAckUnverified(e.target.checked)} />
                Reconheço que a compatibilidade destas versões não pode ser confirmada e quero restaurar mesmo assim.
              </label>
            </div>
          )}
          {shownAcks.legacy && (
            <label className="small row" style={{ gap: 'var(--space-2)' }}>
              <input type="checkbox" checked={ackLegacy} onChange={(e) => setAckLegacy(e.target.checked)} />
              Este backup é anterior à 0.2.0 (sem metadados de compatibilidade). Reconheço que a compatibilidade só é apurada pelo conteúdo do dump.
            </label>
          )}
          {shownAcks.newer && (
            <label className="small row" style={{ gap: 'var(--space-2)' }}>
              <input type="checkbox" checked={ackNewer} onChange={(e) => setAckNewer(e.target.checked)} />
              Foi criado pela versão {restoringSet?.appVersion} (instalada: {st.appVersion}). Se for mais recente, reconheço o risco; o esquema continua a ser verificado.
            </label>
          )}
          <div className="form-row">
            <div className="field">
              <label htmlFor="rs-confirm">
                Escreva <code>RESTAURAR {restoring}</code>
              </label>
              <input id="rs-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" required />
            </div>
            <div className="field">
              <label htmlFor="rs-pass">A sua palavra-passe</label>
              <input id="rs-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          </div>
          {problem(restore.error) && <div className="alert alert--error" role="alert">{problem(restore.error)}</div>}
          <div className="row">
            <button type="submit" style={{ background: 'var(--color-negative)' }} disabled={confirm !== `RESTAURAR ${restoring}` || !password || (shownAcks.unverified && !ackUnverified) || restore.isPending || busy}>
              {restore.isPending ? 'A iniciar…' : 'Restaurar este backup'}
            </button>
            <button type="button" className="secondary" onClick={() => setRestoring(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* ---------------- Histórico ---------------- */}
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
                      <button className="secondary" onClick={() => setOpenJob(openJob === j.id ? null : j.id)}>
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
