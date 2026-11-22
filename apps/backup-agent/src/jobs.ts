import fs from 'node:fs';
import path from 'node:path';
import type { AgentConfig, Destination } from './config';
import { backupPath, BACKUP_NAME_RE, isBackupName } from './backups';
import { checkDestination } from './destinations';
import { scriptEnv, type Runner, type ScriptName } from './runner';
import type { Job, JobKind, Store } from './state';

export class BusyError extends Error {
  constructor() {
    super('Já existe uma operação de backup ou restauro em curso.');
  }
}
export class InvalidRequestError extends Error {}

export interface Maintenance {
  since: string;
  phase: string;
  jobId: string;
}

const HOUR = 3_600_000;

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

  maintenance(): Maintenance | null {
    try {
      return JSON.parse(fs.readFileSync(this.cfg.maintenanceFile, 'utf8')) as Maintenance;
    } catch {
      return null;
    }
  }

  private setMaintenance(m: Maintenance | null): void {
    if (!m) {
      fs.rmSync(this.cfg.maintenanceFile, { force: true });
      return;
    }
    const tmp = `${this.cfg.maintenanceFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(m), { mode: 0o644 });
    fs.renameSync(tmp, this.cfg.maintenanceFile);
  }

  /** Mantém a bandeira um pouco mais, para a API a ver e reiniciar as ligações à base de dados. */
  private async settleAndClear(): Promise<void> {
    if (this.cfg.maintenanceSettleMs > 0) await new Promise((r) => setTimeout(r, this.cfg.maintenanceSettleMs));
    this.setMaintenance(null);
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
        if (job.status === 'running') this.store.updateJob(job, { status: 'failed', finishedAt: new Date().toISOString(), error: msg, phase: null });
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
    const dest = this.destination(destinationId);
    const job = this.begin('backup', trigger, dest.id);
    return this.launch(job, async () => {
      await this.backupStep(job, dest, false);
    });
  }

  private async backupStep(job: Job, dest: Destination, prerestore: boolean): Promise<string> {
    this.requireUsable(dest);
    const args = prerestore ? ['--label', 'prerestore'] : ['--prune'];
    const r = await this.script(job, prerestore ? 'Backup de segurança' : 'Backup', 'backup.sh', args, {
      BACKUP_DIR: dest.path,
      KEEP_LAST: String(this.store.config.retention.keepLast),
    }, 2 * HOUR);
    if (r.code !== 0 || !r.result?.name) throw new Error(`O backup falhou (código ${r.code}). Ver o registo.`);
    const name = r.result.name;
    if (!BACKUP_NAME_RE.test(name)) throw new Error('O script devolveu um nome de backup inválido.');
    this.store.updateJob(job, { backupName: name, sizeBytes: Number(r.result.bytes ?? 0) || null });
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

  startRehearse(destinationId: string, name: string): Job {
    const dest = this.destination(destinationId);
    if (!isBackupName(name)) throw new InvalidRequestError('Nome de backup inválido.');
    const dir = backupPath(dest, name);
    const job = this.begin('rehearse', 'manual', dest.id, name);
    return this.launch(job, async () => {
      this.requireUsable(dest);
      const r = await this.script(job, 'Restauro isolado (ensaio)', 'restore-isolated.sh', [dir], {}, 2 * HOUR);
      if (r.code !== 0) throw new Error('O ensaio de restauro falhou. Ver o registo.');
    });
  }

  startRestore(destinationId: string, name: string, confirm: string): Job {
    const dest = this.destination(destinationId);
    if (!isBackupName(name)) throw new InvalidRequestError('Nome de backup inválido.');
    if (confirm !== `RESTAURAR ${name}`) throw new InvalidRequestError('Confirmação em falta ou incorreta.');
    if (this.maintenance()) throw new InvalidRequestError('O sistema já está em manutenção; resolva a situação anterior primeiro.');
    const dir = backupPath(dest, name);
    const job = this.begin('restore', 'manual', dest.id, name);
    return this.launch(job, async () => {
      this.requireUsable(dest);
      const must = async (phase: string, script: ScriptName, args: string[], timeout: number): Promise<void> => {
        const r = await this.script(job, phase, script, args, {}, timeout);
        if (r.code !== 0) throw new Error(`Falhou em «${phase}» (código ${r.code}). Nada foi alterado.`);
      };
      await must('Verificação de integridade', 'verify-backup.sh', [dir], HOUR);
      await must('Restauro isolado (ensaio)', 'restore-isolated.sh', [dir], 2 * HOUR);
      // Bloqueio ANTES do backup de segurança: nada pode ser escrito entre o
      // estado guardado e o estado substituído.
      this.setMaintenance({ since: new Date().toISOString(), phase: 'Restauro', jobId: job.id });
      let safety: string;
      try {
        safety = await this.backupStep(job, dest, true);
      } catch (e) {
        this.setMaintenance(null);
        throw e;
      }
      this.store.appendLog(job.id, `Backup de segurança criado: ${safety}`);

      const r = await this.script(job, 'Restauro (escritas bloqueadas)', 'restore-live.sh', [dir], {}, 2 * HOUR);
      if (r.code === 0) {
        await this.settleAndClear();
        this.store.appendLog(job.id, 'Restauro concluído e verificado. Escritas reativadas.');
        return;
      }
      if (r.code === 1 || r.code === 75) {
        // Falhou antes de alterar o que quer que fosse (ex.: base restaurada com contagens diferentes).
        await this.settleAndClear();
        throw new Error(`O restauro falhou antes de alterar o sistema; nada foi substituído (backup de segurança: ${safety}). Ver o registo.`);
      }
      if (r.code === 2) {
        // O script desfez a troca: o estado anterior foi reposto e verificado.
        await this.settleAndClear();
        throw new Error(`O restauro falhou e o estado anterior foi reposto (backup de segurança: ${safety}). Ver o registo.`);
      }
      this.store.updateJob(job, {
        status: 'needs_attention',
        finishedAt: new Date().toISOString(),
        error: `O restauro falhou e o estado não pôde ser reposto automaticamente. As escritas continuam bloqueadas. Backup de segurança: ${safety}. Ver o procedimento de recuperação.`,
        phase: null,
      });
    });
  }
}
