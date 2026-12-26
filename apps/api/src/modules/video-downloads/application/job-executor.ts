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
  | { status: 'not-found' }
  | { status: 'invalid-state'; state: JobState };

/**
 * Runs one persisted job that is still queued. Every state change is written
 * through the repository, which filters by household. Retry scheduling and
 * concurrency belong to the caller; cancellation of a running job is not
 * handled here yet.
 */
export class DownloadJobExecutor {
  constructor(private readonly deps: DownloadJobExecutorDeps) {}

  async execute(householdId: string, jobId: string): Promise<ExecuteResult> {
    const job = await this.deps.repo.find(householdId, jobId);
    if (!job) return { status: 'not-found' };
    if (job.state !== 'queued') return { status: 'invalid-state', state: job.state };

    await this.deps.repo.update(householdId, jobId, {
      state: 'running',
      attempt: job.attempt + 1,
      updatedAt: this.deps.now(),
    });

    try {
      const { bytes } = await this.deps.download.download({
        sourceUrl: job.sourceUrl,
        formatId: job.formatId,
        maxBytes: this.deps.maxBytesPerJob,
        signal: new AbortController().signal,
      });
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
      const reason: FailureReason = error instanceof DownloadFailure ? error.reason : 'provider-unavailable';
      return this.fail(householdId, jobId, reason);
    }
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
