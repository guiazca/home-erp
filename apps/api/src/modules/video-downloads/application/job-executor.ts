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
  now: () => Date;
}

export type ExecuteResult =
  | { status: 'completed'; bytes: bigint }
  | { status: 'failed'; reason: FailureReason }
  | { status: 'cancelled' }
  | { status: 'not-found' }
  | { status: 'invalid-state'; state: JobState };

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
      updatedAt: this.deps.now(),
    });
    if (!claimed) {
      const current = await this.deps.repo.find(householdId, jobId);
      return current ? { status: 'invalid-state', state: current.state } : { status: 'not-found' };
    }

    const key = inFlightKey(householdId, jobId);
    const controller = new AbortController();
    this.inFlight.set(key, controller);
    try {
      const { bytes } = await this.deps.download.download({
        sourceUrl: job.sourceUrl,
        formatId: job.formatId,
        maxBytes: this.deps.maxBytesPerJob,
        signal: controller.signal,
      });
      // A cancel that arrived while the adapter was finishing wins: the job stays cancelled.
      if (controller.signal.aborted) return { status: 'cancelled' };
      if (bytes > this.deps.maxBytesPerJob) {
        return this.fail(householdId, jobId, 'storage-full');
      }
      await this.deps.repo.update(householdId, jobId, {
        state: 'completed',
        bytes,
        failureReason: null,
        updatedAt: this.deps.now(),
      });
      return { status: 'completed', bytes };
    } catch (error) {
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
    await this.deps.repo.update(householdId, jobId, { state: 'cancelled', updatedAt: this.deps.now() });
    return { status: 'ok' };
  }

  private async fail(householdId: string, jobId: string, reason: FailureReason): Promise<ExecuteResult> {
    await this.deps.repo.update(householdId, jobId, {
      state: 'failed',
      failureReason: reason,
      updatedAt: this.deps.now(),
    });
    return { status: 'failed', reason };
  }
}

function inFlightKey(householdId: string, jobId: string): string {
  return `${householdId}:${jobId}`;
}
