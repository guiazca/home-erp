import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Schedule } from './schedule';

export type JobKind = 'backup' | 'verify' | 'rehearse' | 'restore';
export type JobStatus = 'running' | 'succeeded' | 'failed' | 'interrupted' | 'skipped' | 'needs_attention';

export interface Job {
  id: string;
  kind: JobKind;
  trigger: 'manual' | 'schedule';
  status: JobStatus;
  phase: string | null;
  startedAt: string;
  finishedAt: string | null;
  destinationId: string;
  backupName: string | null;
  sizeBytes: number | null;
  /** Mensagem curta e já sanitizada. */
  error: string | null;
}

export interface BackupConfig {
  destinationId: string;
  schedule: Schedule;
  retention: { keepLast: number };
  /** Último instante agendado já consumido (evita repetir e permite recuperar uma execução perdida). */
  lastScheduledSlot: string | null;
}

interface StateFile {
  config: BackupConfig;
  jobs: Job[];
}

const MAX_JOBS = 200;
const MAX_LOG_BYTES = 256 * 1024;

export class Store {
  private data: StateFile;
  private readonly file: string;
  private readonly logDir: string;

  /** Where an unreadable state file was kept aside on this start, or null. */
  recoveredFrom: string | null = null;

  constructor(
    private readonly dir: string,
    defaults: BackupConfig,
  ) {
    fs.mkdirSync(path.join(dir, 'logs'), { recursive: true, mode: 0o700 });
    this.file = path.join(dir, 'state.json');
    this.logDir = path.join(dir, 'logs');
    this.data = { config: defaults, jobs: [] };
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (e) {
      // Only a missing file is a first start; any other read failure must not be papered over by a write.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      this.persist();
      return;
    }
    let parsed: Partial<StateFile>;
    try {
      parsed = JSON.parse(raw) as Partial<StateFile>;
    } catch {
      // Unreadable state (history, schedule, last slot): kept aside, never overwritten.
      const kept = path.join(dir, `state.json.corrupt-${Date.now()}`);
      fs.renameSync(this.file, kept);
      // Reported in the status: the schedule restarts off, and an operator must see why (L6-05).
      this.recoveredFrom = kept;
      this.persist();
      return;
    }
    this.data = { config: { ...defaults, ...parsed.config }, jobs: parsed.jobs ?? [] };
  }

  private persist(): void {
    const tmp = `${this.file}.${process.pid}.tmp`;
    // Synced before the rename: a power cut must not leave the state file truncated (senior review, 02 L6-04).
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(this.data, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.file);
  }

  get config(): BackupConfig {
    return this.data.config;
  }

  setConfig(config: BackupConfig): void {
    this.data.config = config;
    this.persist();
  }

  get jobs(): Job[] {
    return this.data.jobs;
  }

  createJob(init: Pick<Job, 'kind' | 'trigger' | 'destinationId'> & Partial<Pick<Job, 'backupName' | 'status' | 'error'>>): Job {
    const now = new Date().toISOString();
    const job: Job = {
      id: randomUUID(),
      kind: init.kind,
      trigger: init.trigger,
      status: init.status ?? 'running',
      phase: null,
      startedAt: now,
      finishedAt: init.status && init.status !== 'running' ? now : null,
      destinationId: init.destinationId,
      backupName: init.backupName ?? null,
      sizeBytes: null,
      error: init.error ?? null,
    };
    const dropped = this.data.jobs.slice(MAX_JOBS - 1);
    this.data.jobs.unshift(job);
    this.data.jobs.length = Math.min(this.data.jobs.length, MAX_JOBS);
    // A job that leaves the history takes its log file with it (L6-08).
    for (const old of dropped) this.removeLog(old.id);
    this.persist();
    return job;
  }

  updateJob(job: Job, patch: Partial<Job>): void {
    Object.assign(job, patch);
    this.persist();
  }

  findJob(id: string): Job | undefined {
    return this.data.jobs.find((j) => j.id === id);
  }

  private removeLog(jobId: string): void {
    try {
      fs.rmSync(path.join(this.logDir, `${jobId}.log`), { force: true });
    } catch {
      // A log that cannot be removed does not stop the job history from moving on.
    }
  }

  appendLog(jobId: string, line: string): void {
    const file = path.join(this.logDir, `${jobId}.log`);
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) return;
      fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
    } catch {
      /* o log nunca derruba uma operação */
    }
  }

  readLog(jobId: string): string {
    try {
      return fs.readFileSync(path.join(this.logDir, `${jobId}.log`), 'utf8');
    } catch {
      return '';
    }
  }
}
