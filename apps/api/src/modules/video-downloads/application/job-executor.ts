import { progressPercent } from '../domain/download-progress';
import type { FailureReason } from '../domain/retry-policy';
import type { JobState } from '../domain/job-state';
import { DownloadFailure, type DownloadPort } from './job-runner';
import type { DownloadJobRepository } from './job-service';

export interface DownloadJobExecutorDeps {
  repo: DownloadJobRepository;
  /** External transfer port. Production wires the yt-dlp adapter; tests use fakes. */
  download: DownloadPort;
  /** Most bytes one job may produce. The adapter is asked not to write past it. */
  maxBytesPerJob: bigint;
  /**
   * Most bytes a household may keep in completed downloads. Undefined means no household budget.
   * Only completed jobs count, so a failed or cancelled attempt never uses up the budget.
   */
  storageBudgetBytes?: bigint;
  now: () => Date;
}

export type ExecuteResult =
  | { status: 'completed'; bytes: bigint }
  | { status: 'failed'; reason: FailureReason }
  | { status: 'cancelled' }
  | { status: 'requeued' }
  | { status: 'not-found' }
  | { status: 'invalid-state'; state: JobState };

/** Abort reason of an attempt stopped by the application itself, not by the user. */
const INTERRUPTED = 'interrupted';

export type CancelRunningResult = { status: 'ok' } | { status: 'not-running' };

/**
 * Runs one persisted job that is still queued. Every state change is written
 * through the repository, which filters by household. Retry scheduling and
 * concurrency belong to the caller. A running attempt can be cancelled with
 * `cancelRunning`, but only from the process that started it.
 */
export class DownloadJobExecutor {
  /** In-flight attempts of this process, keyed by household and job so a cancel never crosses households. */
  private readonly inFlight = new Map<string, AbortController>();

  constructor(private readonly deps: DownloadJobExecutorDeps) {}

  async execute(householdId: string, jobId: string): Promise<ExecuteResult> {
    const job = await this.deps.repo.find(householdId, jobId);
    if (!job) return { status: 'not-found' };
    if (job.state !== 'queued') return { status: 'invalid-state', state: job.state };

    // Conditional claim: a cancel that landed after the read makes this lose, and nothing runs.
    const claimed = await this.deps.repo.transition(householdId, jobId, 'queued', {
      state: 'running',
      attempt: job.attempt + 1,
      progress: null,
      updatedAt: this.deps.now(),
    });
    if (!claimed) {
      const current = await this.deps.repo.find(householdId, jobId);
      return current ? { status: 'invalid-state', state: current.state } : { status: 'not-found' };
    }

    const key = inFlightKey(householdId, jobId);
    const controller = new AbortController();
    this.inFlight.set(key, controller);
    // Progress writes are chained so they land in order, and each one is guarded by `running`:
    // a report that arrives after a cancel or a completion writes nothing.
    let lastPercent: number | null = null;
    let progressWrites: Promise<unknown> = Promise.resolve();
    const reportProgress = (downloaded: number, total: number | null): void => {
      const percent = progressPercent(downloaded, total);
      if (percent === null || percent === lastPercent) return;
      lastPercent = percent;
      progressWrites = progressWrites
        .then(() => this.deps.repo.transition(householdId, jobId, 'running', { progress: percent }))
        .catch(() => undefined);
    };

    try {
      const maxBytes = await this.maxBytesFor(householdId);
      if (maxBytes <= 0n) return await this.fail(householdId, jobId, 'storage-full');
      const { bytes, title } = await this.deps.download.download({
        jobId,
        sourceUrl: job.sourceUrl,
        formatId: job.formatId,
        maxBytes,
        signal: controller.signal,
        reportProgress,
      });
      await progressWrites;
      // A cancel that arrived while the adapter was finishing wins: the job stays cancelled.
      // An interruption that arrived too late changes nothing: the file is already there.
      if (controller.signal.aborted && controller.signal.reason !== INTERRUPTED) return { status: 'cancelled' };
      if (bytes > maxBytes) {
        return this.fail(householdId, jobId, 'storage-full');
      }
      const completed = await this.deps.repo.transition(householdId, jobId, 'running', {
        state: 'completed',
        bytes,
        title: title ?? null,
        progress: 100,
        failureReason: null,
        updatedAt: this.deps.now(),
      });
      return completed ? { status: 'completed', bytes } : { status: 'cancelled' };
    } catch (error) {
      if (controller.signal.reason === INTERRUPTED) return this.requeue(householdId, jobId);
      if (controller.signal.aborted) return { status: 'cancelled' };
      const reason: FailureReason = error instanceof DownloadFailure ? error.reason : 'provider-unavailable';
      return this.fail(householdId, jobId, reason);
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** Aborts an attempt running in this process and marks the job cancelled. */
  async cancelRunning(householdId: string, jobId: string): Promise<CancelRunningResult> {
    const key = inFlightKey(householdId, jobId);
    const controller = this.inFlight.get(key);
    if (!controller) return { status: 'not-running' };
    this.inFlight.delete(key);
    controller.abort();
    const cancelled = await this.deps.repo.transition(householdId, jobId, 'running', { state: 'cancelled', updatedAt: this.deps.now() });
    return cancelled ? { status: 'ok' } : { status: 'not-running' };
  }

  /**
   * Stops every attempt of this process and puts its job back in the queue. Used when
   * the application enters maintenance, so that a restore does not wait for downloads.
   */
  interruptRunning(): void {
    for (const controller of this.inFlight.values()) controller.abort(INTERRUPTED);
  }

  /**
   * The most one attempt may produce: the per-job limit, capped by what the household
   * budget still allows. Zero or less means the budget is already used up.
   */
  private async maxBytesFor(householdId: string): Promise<bigint> {
    const perJob = this.deps.maxBytesPerJob;
    if (this.deps.storageBudgetBytes === undefined) return perJob;
    const used = (await this.deps.repo.list(householdId))
      .filter((record) => record.state === 'completed')
      .reduce((sum, record) => sum + record.bytes, 0n);
    const left = this.deps.storageBudgetBytes - used;
    return left < perJob ? left : perJob;
  }

  /** Not a transition a user can ask for, so it is not in the domain table used by retry. */
  private async requeue(householdId: string, jobId: string): Promise<ExecuteResult> {
    const queued = await this.deps.repo.transition(householdId, jobId, 'running', { state: 'queued', updatedAt: this.deps.now() });
    return queued ? { status: 'requeued' } : { status: 'cancelled' };
  }

  private async fail(householdId: string, jobId: string, reason: FailureReason): Promise<ExecuteResult> {
    const failed = await this.deps.repo.transition(householdId, jobId, 'running', {
      state: 'failed',
      failureReason: reason,
      updatedAt: this.deps.now(),
    });
    return failed ? { status: 'failed', reason } : { status: 'cancelled' };
  }
}

function inFlightKey(householdId: string, jobId: string): string {
  return `${householdId}:${jobId}`;
}
