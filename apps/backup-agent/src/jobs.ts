import fs from 'node:fs';
import path from 'node:path';
import type { AgentConfig, Destination } from './config';
import { backupPath, BACKUP_NAME_RE, isBackupName, listBackups } from './backups';
import { checkDestination } from './destinations';
import { waitForDrainedApi } from './quiescence';
import { SERVICE_ACKS } from './compat';
import { scriptEnv, type Runner, type ScriptName } from './runner';
import type { Job, JobKind, Store } from './state';

import { BusyError, InvalidRequestError } from './errors';

export { BusyError, InvalidRequestError };

export interface Maintenance {
  since: string;
  phase: string;
  jobId: string;
}

const HOUR = 3_600_000;

const COMPAT_TEXT: Record<string, string> = {
  'newer-schema': 'o backup é de um esquema mais recente que o da aplicação instalada',
  'older-schema':
    'o backup é de um esquema mais antigo (só pelo procedimento de recuperação no anfitrião: recover.sh --allow-older-schema)',
  diverged: 'o histórico de migrations do backup diverge do da base atual',
  'metadata-mismatch': 'os metadados do backup não coincidem com o dump (inconsistente ou adulterado)',
  'unknown-schema': 'o backup não tem migrations registadas',
  'unfinished-migrations': 'o backup tem migrations por concluir',
  legacy: 'backup anterior à 0.2.0, sem metadados de compatibilidade: reconheça explicitamente que é um backup antigo',
  'newer-version': 'o backup foi criado por uma versão mais recente da aplicação: reconheça explicitamente',
  'version-unverified': 'não foi possível determinar a compatibilidade das versões (não são SemVer comparáveis): reconheça explicitamente',
  'empty-target': 'a base de destino não tem tabela de migrations',
};

/** Mensagem curta, sem segredos, para uma recusa por incompatibilidade. */
function compatError(codes: string | undefined): string | null {
  if (!codes || codes === '-') return null;
  return `Restauro recusado por compatibilidade: ${codes
    .split(',')
    .map((c) => COMPAT_TEXT[c] ?? c)
    .join('; ')}. Nada foi alterado.`;
}

/**
 * Executa UMA operação de cada vez (backup, verificação, ensaio ou restauro).
 * O estado do restauro vive no disco do serviço, não na base de dados que está
 * a ser substituída, por isso o histórico sobrevive ao restauro.
 */
export class JobManager {
  private current: Job | null = null;
  private done: Promise<void> = Promise.resolve();

  constructor(
    private readonly cfg: AgentConfig,
    private readonly store: Store,
    private readonly run: Runner,
    private readonly sanitize: (s: string) => string,
    private readonly destCheck: (d: Destination) => ReturnType<typeof checkDestination> = (d) =>
      checkDestination(d, { requireMount: cfg.requireMount }),
    private readonly waitForApi: (blockId: string) => Promise<void> = (blockId) =>
      waitForDrainedApi(blockId, { url: cfg.apiUrl, timeoutMs: cfg.drainTimeoutMs }),
  ) {}

  get running(): Job | null {
    return this.current;
  }

  /** Para testes: espera pela operação em curso. */
  idle(): Promise<void> {
    return this.done;
  }

  destination(id: string): Destination {
    const d = this.cfg.destinations.find((x) => x.id === id);
    if (!d) throw new InvalidRequestError('Destino não autorizado.');
    return d;
  }

  // -- Manutenção (bloqueio de escritas na API) -----------------------------

  /**
   * Fails closed: only a missing file means "no maintenance". An unreadable or corrupt file
   * (truncated mid-write, permissions) blocks, because the state it guards may be half restored
   * (senior review L6-02). Clearing it is an explicit operator action.
   */
  maintenance(): Maintenance | null {
    try {
      return JSON.parse(fs.readFileSync(this.cfg.maintenanceFile, 'utf8')) as Maintenance;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return { since: 'desconhecido', phase: 'ficheiro de manutenção ilegível', jobId: 'unreadable' };
    }
  }

  private setMaintenance(m: Maintenance | null): void {
    if (!m) {
      fs.rmSync(this.cfg.maintenanceFile, { force: true });
      return;
    }
    const tmp = `${this.cfg.maintenanceFile}.tmp`;
    // Synced before the rename: a marker cut short by a power failure would read as unreadable (senior review, 02 L6-04).
    const fd = fs.openSync(tmp, 'w', 0o644);
    try {
      fs.writeFileSync(fd, JSON.stringify(m));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.cfg.maintenanceFile);
  }

  /**
   * An operation only lifts the block it set. Another one (a recovery from the
   * host, or one left on purpose over an uncertain state) is not its to remove.
   */
  private liftOwnBlock(job: Job): void {
    if (this.maintenance()?.jobId === job.id) this.setMaintenance(null);
  }

  /** Mantém a bandeira um pouco mais, para a API a ver e reiniciar as ligações à base de dados. */
  private async settleAndClear(job: Job): Promise<void> {
    if (this.cfg.maintenanceSettleMs > 0) await new Promise((r) => setTimeout(r, this.cfg.maintenanceSettleMs));
    this.liftOwnBlock(job);
  }

  clearMaintenance(): void {
    if (this.current) throw new BusyError();
    this.setMaintenance(null);
  }

  // -- Arranque: recuperar de interrupções ----------------------------------

  recoverAfterRestart(): void {
    for (const job of this.store.jobs) {
      if (job.status !== 'running') continue;
      const restoring = job.kind === 'restore' && this.maintenance()?.jobId === job.id;
      this.store.updateJob(job, {
        status: restoring ? 'needs_attention' : 'interrupted',
        finishedAt: new Date().toISOString(),
        error: restoring
          ? 'O serviço foi interrompido durante o restauro. As escritas continuam bloqueadas: ver o procedimento de recuperação.'
          : 'O serviço foi interrompido a meio desta operação.',
      });
    }
    // Conjuntos parciais deixados por um backup interrompido nunca são válidos.
    for (const d of this.cfg.destinations) {
      try {
        for (const e of fs.readdirSync(d.path)) {
          if (e.startsWith('.partial-home-erp-')) fs.rmSync(path.join(d.path, e), { recursive: true, force: true });
        }
      } catch {
        /* destino indisponível */
      }
    }
  }

  // -- Operações -------------------------------------------------------------

  private begin(kind: JobKind, trigger: 'manual' | 'schedule', destinationId: string, backupName?: string): Job {
    if (this.current) throw new BusyError();
    const job = this.store.createJob({ kind, trigger, destinationId, backupName });
    this.current = job;
    return job;
  }

  private launch(job: Job, body: () => Promise<void>): Job {
    this.done = (async () => {
      try {
        await body();
        if (job.status === 'running') this.store.updateJob(job, { status: 'succeeded', finishedAt: new Date().toISOString(), phase: null });
      } catch (e) {
        const msg = this.sanitize(e instanceof Error ? e.message : String(e));
        this.store.appendLog(job.id, `ERRO: ${msg}`);
        if (job.status === 'running')
          this.store.updateJob(job, { status: 'failed', finishedAt: new Date().toISOString(), error: msg, phase: null });
      } finally {
        this.current = null;
      }
    })();
    return job;
  }

  private async script(job: Job, phase: string, name: ScriptName, args: string[], extra: Record<string, string>, timeoutMs: number) {
    this.store.updateJob(job, { phase });
    this.store.appendLog(job.id, `== ${phase}`);
    return this.run(name, args, scriptEnv(this.cfg, extra), (l) => this.store.appendLog(job.id, this.sanitize(l)), timeoutMs);
  }

  private requireUsable(dest: Destination): void {
    const st = this.destCheck(dest);
    if (!st.ok) throw new Error(`Destino indisponível: ${st.problem ?? 'desconhecido'}`);
  }

  startBackup(trigger: 'manual' | 'schedule', destinationId = this.store.config.destinationId): Job {
    // While writes are blocked the state may be half restored: a backup of it, manual or
    // scheduled, could pass verification and push the good ones out of retention (L6-01).
    if (this.maintenance()) {
      throw new InvalidRequestError(
        trigger === 'schedule'
          ? 'Backup agendado ignorado: o sistema está em manutenção.'
          : 'Backup recusado: o sistema está em manutenção; resolva a situação anterior primeiro.',
      );
    }
    const dest = this.destination(destinationId);
    const job = this.begin('backup', trigger, dest.id);
    return this.launch(job, async () => {
      await this.backupStep(job, dest, false);
    });
  }

  /** Originals missing when the set was made, from the set's own INFO.txt. */
  private damagedOriginals(dest: Destination, name: string): number {
    return listBackups(dest).find((b) => b.name === name)?.originalsDamaged ?? 0;
  }

  private async backupStep(job: Job, dest: Destination, prerestore: boolean): Promise<string> {
    this.requireUsable(dest);
    const args = prerestore ? ['--label', 'prerestore'] : ['--prune'];
    const r = await this.script(
      job,
      prerestore ? 'Backup de segurança' : 'Backup',
      'backup.sh',
      args,
      {
        BACKUP_DIR: dest.path,
        KEEP_LAST: String(this.store.config.retention.keepLast),
      },
      2 * HOUR,
    );
    if (r.code !== 0 || !r.result?.name) throw new Error(`O backup falhou (código ${r.code}). Ver o registo.`);
    const name = r.result.name;
    if (!BACKUP_NAME_RE.test(name)) throw new Error('O script devolveu um nome de backup inválido.');
    // A restore keeps the name of the set it restores. Its safety backup is named
    // in the log and in the error messages, where its state is stated too.
    if (!prerestore) this.store.updateJob(job, { backupName: name, sizeBytes: Number(r.result.bytes ?? 0) || null });
    return name;
  }

  startVerify(destinationId: string, name: string): Job {
    const dest = this.destination(destinationId);
    if (!isBackupName(name)) throw new InvalidRequestError('Nome de backup inválido.');
    const dir = backupPath(dest, name);
    const job = this.begin('verify', 'manual', dest.id, name);
    return this.launch(job, async () => {
      this.requireUsable(dest);
      const r = await this.script(job, 'Verificação de integridade', 'verify-backup.sh', [dir], {}, HOUR);
      if (r.code !== 0) throw new Error('A verificação falhou: o backup não está íntegro. Ver o registo.');
    });
  }

  startRehearse(destinationId: string, name: string, acknowledge: string[] = []): Job {
    const ack = this.validateAcks(acknowledge);
    const dest = this.destination(destinationId);
    if (!isBackupName(name)) throw new InvalidRequestError('Nome de backup inválido.');
    const dir = backupPath(dest, name);
    const job = this.begin('rehearse', 'manual', dest.id, name);
    return this.launch(job, async () => {
      this.requireUsable(dest);
      const r = await this.script(job, 'Restauro isolado (ensaio)', 'restore-isolated.sh', [dir], { COMPAT_ACK: ack }, 2 * HOUR);
      if (r.code !== 0)
        throw new Error(
          compatError(r.result?.compat === 'blocked' ? r.result.codes : undefined) ?? 'O ensaio de restauro falhou. Ver o registo.',
        );
    });
  }

  /**
   * The flag only asks the API to stop. Without its confirmation nothing is
   * saved or replaced, and the block is lifted: nothing was changed.
   */
  private async awaitQuietApi(job: Job): Promise<void> {
    const phase = 'A aguardar o fim das escritas';
    this.store.updateJob(job, { phase });
    this.store.appendLog(job.id, `== ${phase}`);
    try {
      await this.waitForApi(job.id);
    } catch (e) {
      await this.settleAndClear(job);
      throw new Error(
        `A API não confirmou que as escritas estavam paradas (${e instanceof Error ? e.message : String(e)}). ` +
          'O restauro não começou e nada foi alterado. Tente de novo; se se repetir, reinicie o contentor da API.',
      );
    }
    this.store.appendLog(job.id, 'A API confirmou: escritas bloqueadas e nenhuma em curso.');
  }

  /** O serviço só aceita reconhecimentos «seguros»; os restantes só pelo recover.sh no anfitrião. */
  private validateAcks(list: string[]): string {
    for (const a of list) {
      if (!(SERVICE_ACKS as string[]).includes(a)) {
        throw new InvalidRequestError(`Reconhecimento «${a}» não permitido por aqui (ver o procedimento de recuperação no anfitrião).`);
      }
    }
    return [...new Set(list)].join(',');
  }

  startRestore(destinationId: string, name: string, confirm: string, acknowledge: string[] = []): Job {
    const ack = this.validateAcks(acknowledge);
    const dest = this.destination(destinationId);
    if (!isBackupName(name)) throw new InvalidRequestError('Nome de backup inválido.');
    if (confirm !== `RESTAURAR ${name}`) throw new InvalidRequestError('Confirmação em falta ou incorreta.');
    if (this.maintenance()) throw new InvalidRequestError('O sistema já está em manutenção; resolva a situação anterior primeiro.');
    const dir = backupPath(dest, name);
    const damaged = this.damagedOriginals(dest, name);
    if (damaged > 0) {
      throw new InvalidRequestError(
        `Este backup está incompleto: ${damaged} ficheiro(s) original(is) em falta ou alterado(s) quando foi feito. Não pode ser restaurado.`,
      );
    }
    const job = this.begin('restore', 'manual', dest.id, name);
    return this.launch(job, async () => {
      this.requireUsable(dest);
      const must = async (phase: string, script: ScriptName, args: string[], timeout: number): Promise<void> => {
        const r = await this.script(job, phase, script, args, { COMPAT_ACK: ack }, timeout);
        if (r.code !== 0) {
          throw new Error(
            compatError(r.result?.compat === 'blocked' ? r.result.codes : undefined) ??
              `Falhou em «${phase}» (código ${r.code}). Nada foi alterado.`,
          );
        }
      };
      await must('Verificação de integridade', 'verify-backup.sh', [dir], HOUR);
      await must('Restauro isolado (ensaio)', 'restore-isolated.sh', [dir], 2 * HOUR);
      // Asked again: verification and rehearsal take long enough for a recovery
      // from the host to have started and set its own block.
      if (this.maintenance()) {
        throw new Error(
          'Entretanto apareceu outro bloqueio de escritas (por exemplo, uma recuperação no anfitrião). O restauro não começou e nada foi alterado.',
        );
      }
      // Bloqueio ANTES do backup de segurança: nada pode ser escrito entre o
      // estado guardado e o estado substituído.
      this.setMaintenance({ since: new Date().toISOString(), phase: 'Restauro', jobId: job.id });
      await this.awaitQuietApi(job);
      let safety: string;
      try {
        safety = await this.backupStep(job, dest, true);
      } catch (e) {
        this.liftOwnBlock(job);
        throw e;
      }
      this.store.appendLog(job.id, `Backup de segurança criado: ${safety}`);
      const safetyDamaged = this.damagedOriginals(dest, safety);
      const safetyWarning =
        safetyDamaged > 0
          ? `AVISO: o backup de segurança ${safety} está INCOMPLETO (${safetyDamaged} ficheiro(s) original(is) em falta ou alterado(s)) e não pode ser restaurado.`
          : null;
      if (safetyWarning) this.store.appendLog(job.id, safetyWarning);
      const safetyNote = safetyDamaged > 0 ? `${safety}, INCOMPLETO e não restaurável` : safety;

      const r = await this.script(job, 'Restauro (escritas bloqueadas)', 'restore-live.sh', [dir], { COMPAT_ACK: ack }, 2 * HOUR);
      if (r.code === 0) {
        await this.settleAndClear(job);
        this.store.appendLog(job.id, 'Restauro concluído e verificado. Escritas reativadas.');
        // Repeated last, where it is read: the way back is not a restorable backup.
        if (safetyWarning) this.store.appendLog(job.id, safetyWarning);
        return;
      }
      if (r.code === 1 || r.code === 75) {
        // Falhou antes de alterar o que quer que fosse (ex.: base restaurada com contagens diferentes).
        await this.settleAndClear(job);
        throw new Error(
          `O restauro falhou antes de alterar o sistema; nada foi substituído (backup de segurança: ${safetyNote}). Ver o registo.`,
        );
      }
      if (r.code === 2) {
        // O script desfez a troca: o estado anterior foi reposto e verificado.
        await this.settleAndClear(job);
        throw new Error(`O restauro falhou e o estado anterior foi reposto (backup de segurança: ${safetyNote}). Ver o registo.`);
      }
      this.store.updateJob(job, {
        status: 'needs_attention',
        finishedAt: new Date().toISOString(),
        error: `O restauro falhou e o estado não pôde ser reposto automaticamente. As escritas continuam bloqueadas. Backup de segurança: ${safetyNote}. Ver o procedimento de recuperação.`,
        phase: null,
      });
    });
  }
}
