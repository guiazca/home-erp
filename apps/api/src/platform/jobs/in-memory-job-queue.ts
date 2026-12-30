import { LOST_WORKER, MAX_ATTEMPTS, retryDelayMs } from './retry-policy';

export type JobStatus = 'queued' | 'running' | 'done' | 'dead';
export type NewJob = { householdId: string; kind: string; payload: unknown; runAfter: Date };
export type Job = {
  id: string;
  householdId: string;
  kind: string;
  payload: unknown;
  runAfter: Date;
  attempts: number;
  /** When the current run started; null while the job is not running. */
  startedAt: Date | null;
  status: JobStatus;
  lastError: string | null;
};

/** Reference queue for tests. The PostgreSQL adapter must keep the same rules. */
export class InMemoryJobQueue {
  private readonly jobs = new Map<string, Job>();
  private seq = 0;

  enqueue(input: NewJob): string {
    const id = `job-${++this.seq}`;
    this.jobs.set(id, { id, ...input, attempts: 0, startedAt: null, status: 'queued', lastError: null });
    return id;
  }

  /** Oldest due job (of the given kinds, when named), moved to running. Returns null when nothing is due. */
  claimNext(now: Date, kinds?: readonly string[]): Job | null {
    const due = [...this.jobs.values()]
      .filter((j) => j.status === 'queued' && j.runAfter.getTime() <= now.getTime() && (kinds?.includes(j.kind) ?? true))
      .sort((a, b) => a.runAfter.getTime() - b.runAfter.getTime())[0];
    if (!due) return null;
    due.status = 'running';
    due.attempts += 1;
    due.startedAt = now;
    return due;
  }

  complete(id: string): void {
    const job = this.jobs.get(id);
    if (job?.status !== 'running') return;
    job.status = 'done';
    job.startedAt = null;
  }

  fail(id: string, error: string, now: Date): void {
    const job = this.jobs.get(id);
    if (job?.status !== 'running') return;
    this.giveBack(job, error, now, retryDelayMs(job.attempts));
  }

  /** Puts a claimed job back for later. The run does not count as an attempt. */
  defer(id: string, runAfter: Date): void {
    const job = this.jobs.get(id);
    if (job?.status !== 'running') return;
    job.status = 'queued';
    job.startedAt = null;
    job.attempts -= 1;
    job.runAfter = runAfter;
  }

  /** Forgets finished jobs of the named kinds that were due before `dueBefore`. Dead jobs stay. */
  purgeDone(dueBefore: Date, kinds: readonly string[]): number {
    const old = [...this.jobs.values()].filter((j) => j.status === 'done' && j.runAfter < dueBefore && kinds.includes(j.kind));
    for (const job of old) this.jobs.delete(job.id);
    return old.length;
  }

  /** Jobs left running by a worker that died: retried now, or dead after the last attempt. */
  releaseStale(startedBefore: Date, now: Date, kinds?: readonly string[]): number {
    const stale = [...this.jobs.values()].filter(
      (j) => j.status === 'running' && j.startedAt !== null && j.startedAt < startedBefore && (kinds?.includes(j.kind) ?? true),
    );
    for (const job of stale) this.giveBack(job, LOST_WORKER, now, 0);
    return stale.length;
  }

  private giveBack(job: Job, error: string, now: Date, delayMs: number): void {
    job.lastError = error;
    job.startedAt = null;
    if (job.attempts >= MAX_ATTEMPTS) {
      job.status = 'dead';
      return;
    }
    job.status = 'queued';
    job.runAfter = new Date(now.getTime() + delayMs);
  }

  status(id: string): JobStatus | undefined {
    return this.jobs.get(id)?.status;
  }
}
