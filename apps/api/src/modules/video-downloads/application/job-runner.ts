import { admitQueuedJobs, fitsStorageLimit } from '../domain/queue-limits';
import { type FailureReason, type RetryPolicy, shouldRetry, nextRetryDelayMs } from '../domain/retry-policy';
import { canTransition, type JobState } from '../domain/job-state';
import { progressPercent } from '../domain/download-progress';

/** A failure a download adapter reports with a domain reason. */
export class DownloadFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
    this.name = 'DownloadFailure';
  }
}

export interface DownloadRequest {
  /** Names where the result is kept, so that it can be found again from the job alone. */
  jobId: string;
  sourceUrl: string;
  formatId: string;
  /** Most bytes the adapter may write for this job. */
  maxBytes: bigint;
  signal: AbortSignal;
  /** Optional progress callback; `totalBytes` is null when the size is not known yet. */
  reportProgress?: (downloadedBytes: number, totalBytes: number | null) => void;
}

/**
 * Port to the external transfer. Adapters must reject with DownloadFailure
 * and must stop writing when `signal` aborts. Tests use fakes; no external tool is bundled.
 */
export interface DownloadPort {
  download(request: DownloadRequest): Promise<{ bytes: bigint; title?: string | null }>;
}

export interface QueueJob {
  id: string;
  sourceUrl: string;
  formatId: string;
}

export interface JobSnapshot extends QueueJob {
  state: JobState;
  /** Started attempts so far. */
  attempt: number;
  /** Earliest epoch ms at which a queued job may start again. */
  notBefore: number;
  bytes: bigint;
  /** Whole percentage while running, 100 when completed, null when unknown. */
  progress: number | null;
  failure?: FailureReason;
}

export interface JobRunnerOptions {
  download: DownloadPort;
  maxConcurrency: number;
  retryPolicy: RetryPolicy;
  storageLimitBytes: bigint;
  now: () => number;
}

interface JobRecord {
  job: QueueJob;
  state: JobState;
  attempt: number;
  notBefore: number;
  bytes: bigint;
  progress: number | null;
  failure?: FailureReason;
  controller?: AbortController;
}

/**
 * In-memory download queue. Holds no timers: the caller drives it with `tick()`.
 * Persistence and HTTP exposure are out of scope for this increment.
 */
export class JobRunner {
  private readonly records = new Map<string, JobRecord>();
  private usedBytes = 0n;

  constructor(private readonly options: JobRunnerOptions) {
    if (!Number.isInteger(options.maxConcurrency) || options.maxConcurrency < 1) {
      throw new RangeError('maxConcurrency must be a positive integer');
    }
  }

  enqueue(job: QueueJob): void {
    if (this.records.has(job.id)) {
      throw new Error(`job ${job.id} already exists`);
    }
    this.records.set(job.id, { job, state: 'queued', attempt: 0, notBefore: 0, bytes: 0n, progress: null });
  }

  get(id: string): JobSnapshot | undefined {
    const r = this.records.get(id);
    if (!r) return undefined;
    return {
      ...r.job,
      state: r.state,
      attempt: r.attempt,
      notBefore: r.notBefore,
      bytes: r.bytes,
      progress: r.progress,
      failure: r.failure,
    };
  }

  /** Cancels a queued or running job. Returns false when the job cannot be cancelled. */
  cancel(id: string): boolean {
    const r = this.records.get(id);
    if (!r || !canTransition(r.state, 'cancelled')) return false;
    r.state = 'cancelled';
    r.controller?.abort();
    return true;
  }

  /** Re-queues a failed or cancelled job with a fresh attempt count. */
  retry(id: string): boolean {
    const r = this.records.get(id);
    if (!r || !canTransition(r.state, 'queued')) return false;
    r.state = 'queued';
    r.attempt = 0;
    r.notBefore = 0;
    r.progress = null;
    r.failure = undefined;
    return true;
  }

  /**
   * Starts every queued job admitted by the concurrency limit and resolves
   * when those attempts settle. Jobs waiting for a backoff are skipped.
   */
  async tick(): Promise<void> {
    const now = this.options.now();
    const queuedIds = [...this.records.values()].filter((r) => r.state === 'queued' && r.notBefore <= now).map((r) => r.job.id);
    const running = [...this.records.values()].filter((r) => r.state === 'running').length;
    const admitted = admitQueuedJobs({
      queuedJobIds: queuedIds,
      runningCount: running,
      maxConcurrency: this.options.maxConcurrency,
    });
    await Promise.all(admitted.map((id) => this.run(this.records.get(id)!)));
  }

  private async run(r: JobRecord): Promise<void> {
    r.state = 'running';
    r.attempt += 1;
    const controller = new AbortController();
    r.controller = controller;
    const maxBytes = this.options.storageLimitBytes - this.usedBytes;

    try {
      const { bytes } = await this.options.download.download({
        jobId: r.job.id,
        sourceUrl: r.job.sourceUrl,
        formatId: r.job.formatId,
        maxBytes,
        signal: controller.signal,
        reportProgress: (downloaded, total) => {
          if (r.state !== 'running') return; // late reports after cancel or completion
          r.progress = progressPercent(downloaded, total);
        },
      });
      if (r.state !== 'running') return; // cancelled while in flight
      if (!fitsStorageLimit({ usedBytes: this.usedBytes, fileBytes: bytes, limitBytes: this.options.storageLimitBytes })) {
        this.fail(r, 'storage-full');
        return;
      }
      this.usedBytes += bytes;
      r.bytes = bytes;
      this.move(r, 'completed');
      r.progress = 100;
    } catch (error) {
      if (r.state !== 'running') return; // cancelled while in flight
      const reason = error instanceof DownloadFailure ? error.reason : 'provider-unavailable';
      this.fail(r, reason);
    } finally {
      r.controller = undefined;
    }
  }

  private fail(r: JobRecord, reason: FailureReason): void {
    const { retryPolicy, now } = this.options;
    this.move(r, 'failed');
    r.failure = reason;
    if (shouldRetry(reason, r.attempt, retryPolicy)) {
      const delay = nextRetryDelayMs(r.attempt, retryPolicy)!;
      this.move(r, 'queued');
      r.notBefore = now() + delay;
      r.progress = null;
    }
  }

  private move(r: JobRecord, to: JobState): void {
    if (!canTransition(r.state, to)) {
      throw new Error(`invalid job transition ${r.state} -> ${to}`);
    }
    r.state = to;
  }
}
