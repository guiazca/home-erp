import { canTransition, type JobState } from '../domain/job-state';
import { type SourceProvider, type SourceRejection, validateSourceUrl } from '../domain/source-url';

/** Opaque format key chosen by the user; restricted so it can never carry shell or path syntax. */
const FORMAT_ID = /^[A-Za-z0-9_-]{1,100}$/;

export interface DownloadJobRecord {
  id: string;
  householdId: string;
  sourceUrl: string;
  formatId: string;
  state: JobState;
  attempt: number;
  bytes: bigint;
  /** Whole percentage of the running attempt; null when unknown, not running, or not yet reported. */
  progress: number | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DownloadJobPatch = Partial<Pick<DownloadJobRecord, 'state' | 'attempt' | 'bytes' | 'progress' | 'failureReason' | 'updatedAt'>>;

/** Every method receives the household: a record of another household is never returned. */
export interface DownloadJobRepository {
  list(householdId: string): Promise<DownloadJobRecord[]>;
  find(householdId: string, jobId: string): Promise<DownloadJobRecord | null>;
  insert(record: DownloadJobRecord): Promise<void>;
  update(householdId: string, jobId: string, patch: DownloadJobPatch): Promise<void>;
  /**
   * Applies the patch only if the job is still in `from`. Returns false when another
   * writer changed it first, so two writers can never both win the same transition.
   */
  transition(householdId: string, jobId: string, from: JobState, patch: DownloadJobPatch): Promise<boolean>;
}

export interface DownloadJobServiceDeps {
  repo: DownloadJobRepository;
  /** Providers allowed by configuration. Empty by default until the legal review of a source is done. */
  enabledProviders: ReadonlySet<SourceProvider>;
  now: () => Date;
  newId: () => string;
}

/** A household never gets the same URL and format twice while the earlier job is active or already downloaded. */
const DUPLICATE_STATES: ReadonlySet<JobState> = new Set<JobState>(['queued', 'running', 'completed']);

export type EnqueueResult =
  | { status: 'ok'; job: DownloadJobRecord }
  | { status: 'rejected'; reason: SourceRejection | 'format' }
  | { status: 'rejected'; reason: 'duplicate'; jobId: string };

export type CancelResult =
  { status: 'ok'; job: DownloadJobRecord } | { status: 'not-found' } | { status: 'invalid-state'; state: JobState };

export type RetryResult = CancelResult;

export class VideoDownloadJobService {
  constructor(private readonly deps: DownloadJobServiceDeps) {}

  list(householdId: string): Promise<DownloadJobRecord[]> {
    return this.deps.repo.list(householdId);
  }

  get(householdId: string, jobId: string): Promise<DownloadJobRecord | null> {
    return this.deps.repo.find(householdId, jobId);
  }

  async enqueue(householdId: string, sourceUrl: string, formatId: string): Promise<EnqueueResult> {
    if (!FORMAT_ID.test(formatId)) return { status: 'rejected', reason: 'format' };
    const check = validateSourceUrl(sourceUrl, this.deps.enabledProviders);
    if (!check.ok) return { status: 'rejected', reason: check.reason };

    const existing = (await this.deps.repo.list(householdId)).find(
      (job) => job.sourceUrl === check.url && job.formatId === formatId && DUPLICATE_STATES.has(job.state),
    );
    if (existing) return { status: 'rejected', reason: 'duplicate', jobId: existing.id };

    const now = this.deps.now();
    const job: DownloadJobRecord = {
      id: this.deps.newId(),
      householdId,
      sourceUrl: check.url,
      formatId,
      state: 'queued',
      attempt: 0,
      bytes: 0n,
      progress: null,
      failureReason: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.deps.repo.insert(job);
    return { status: 'ok', job };
  }

  /**
   * Only queued jobs are cancelled here. A running job must be stopped by the executor,
   * which owns the attempt; marking it cancelled from here would let the attempt finish later.
   */
  async cancel(householdId: string, jobId: string): Promise<CancelResult> {
    const job = await this.deps.repo.find(householdId, jobId);
    if (!job) return { status: 'not-found' };
    if (job.state !== 'queued' || !canTransition(job.state, 'cancelled')) return { status: 'invalid-state', state: job.state };
    const updatedAt = this.deps.now();
    const cancelled = await this.deps.repo.transition(householdId, jobId, 'queued', { state: 'cancelled', updatedAt });
    if (!cancelled) return this.stateAfterLostRace(householdId, jobId);
    return { status: 'ok', job: { ...job, state: 'cancelled', updatedAt } };
  }

  /** Re-reads a job after a conditional write lost the race, so the answer names the real state. */
  private async stateAfterLostRace(householdId: string, jobId: string): Promise<CancelResult> {
    const current = await this.deps.repo.find(householdId, jobId);
    if (!current) return { status: 'not-found' };
    return { status: 'invalid-state', state: current.state };
  }

  /** Re-queues a failed or cancelled job; the failure reason is cleared and the attempt count kept. */
  async retry(householdId: string, jobId: string): Promise<RetryResult> {
    const job = await this.deps.repo.find(householdId, jobId);
    if (!job) return { status: 'not-found' };
    if (!canTransition(job.state, 'queued')) return { status: 'invalid-state', state: job.state };
    const updatedAt = this.deps.now();
    await this.deps.repo.update(householdId, jobId, { state: 'queued', progress: null, failureReason: null, updatedAt });
    return { status: 'ok', job: { ...job, state: 'queued', progress: null, failureReason: null, updatedAt } };
  }
}
