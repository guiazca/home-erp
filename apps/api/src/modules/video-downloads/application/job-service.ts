import { canTransition, type JobState } from '../domain/job-state';
import type { Readable } from 'node:stream';
import { sanitizeFileName } from '../domain/file-name';
import { type SourceProvider, type SourceRejection, validateSourceUrl } from '../domain/source-url';

/** Opaque format key chosen by the user; restricted so it can never carry shell or path syntax. */
const FORMAT_ID = /^[A-Za-z0-9_-]{1,100}$/;

export interface DownloadJobRecord {
  id: string;
  householdId: string;
  sourceUrl: string;
  formatId: string;
  /** Title given by the source; null until a download completes. */
  title: string | null;
  state: JobState;
  attempt: number;
  bytes: bigint;
  /** Whole percentage of the running attempt; null when unknown, not running, or not yet reported. */
  progress: number | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DownloadJobPatch = Partial<
  Pick<DownloadJobRecord, 'state' | 'attempt' | 'bytes' | 'title' | 'progress' | 'failureReason' | 'updatedAt'>
>;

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
  /** Deletes the job only if it is still in `from`. Returns false when it changed or is gone. */
  remove(householdId: string, jobId: string, from: JobState): Promise<boolean>;
}

/** The finished file of a job, ready to be sent. */
export interface StoredDownload {
  /** Extension with its dot, or an empty string. */
  extension: string;
  bytes: number;
  open: () => Readable;
}

/** Where finished files live. Callers must check the household of the job first. */
export interface DownloadFileStore {
  /** Null when the job has no finished file on disk. */
  find(jobId: string): Promise<StoredDownload | null>;
  /** The jobs that have a finished file, in one look at the disk. */
  jobIds(): Promise<ReadonlySet<string>>;
  /** Removing a file that is not there is not an error. */
  remove(jobId: string): Promise<void>;
}

export interface DownloadJobServiceDeps {
  repo: DownloadJobRepository;
  files: DownloadFileStore;
  /** Providers allowed by configuration. Empty by default until the legal review of a source is done. */
  enabledProviders: ReadonlySet<SourceProvider>;
  now: () => Date;
  newId: () => string;
}

const isUniqueViolation = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'P2002';

/** A household never gets the same URL and format twice while the earlier job is active or already downloaded. */
const DUPLICATE_STATES: ReadonlySet<JobState> = new Set<JobState>(['queued', 'running', 'completed']);

export type EnqueueResult =
  | { status: 'ok'; job: DownloadJobRecord }
  | { status: 'rejected'; reason: SourceRejection | 'format' }
  | { status: 'rejected'; reason: 'duplicate'; jobId: string };

export type CancelResult =
  { status: 'ok'; job: DownloadJobRecord } | { status: 'not-found' } | { status: 'invalid-state'; state: JobState };

export type RetryResult = CancelResult | { status: 'duplicate' };

export type RemoveResult = { status: 'ok' } | { status: 'not-found' } | { status: 'invalid-state'; state: JobState };

export type FileResult = { status: 'ok'; file: StoredDownload; name: string } | { status: 'not-found' } | { status: 'no-file' };

export class VideoDownloadJobService {
  constructor(private readonly deps: DownloadJobServiceDeps) {}

  list(householdId: string): Promise<DownloadJobRecord[]> {
    return this.deps.repo.list(householdId);
  }

  get(householdId: string, jobId: string): Promise<DownloadJobRecord | null> {
    return this.deps.repo.find(householdId, jobId);
  }

  /** Whether the finished file of a job is still on disk: a restored database may name files that are gone. */
  async hasFile(job: DownloadJobRecord): Promise<boolean> {
    return job.state === 'completed' && (await this.deps.files.find(job.id)) !== null;
  }

  /** The jobs of the household, each with whether its file is there. One look at the disk for the whole list. */
  async listWithFiles(householdId: string): Promise<{ job: DownloadJobRecord; hasFile: boolean }[]> {
    const jobs = await this.deps.repo.list(householdId);
    const ids = await this.deps.files.jobIds();
    return jobs.map((job) => ({ job, hasFile: job.state === 'completed' && ids.has(job.id) }));
  }

  /** The finished file of a job of this household, with a name that is safe to save. */
  async file(householdId: string, jobId: string): Promise<FileResult> {
    const job = await this.deps.repo.find(householdId, jobId);
    if (!job) return { status: 'not-found' };
    const file = job.state === 'completed' ? await this.deps.files.find(job.id) : null;
    if (!file) return { status: 'no-file' };
    // The extension is part of what is cleaned: a title such as "Ep. 2" must not lose its end to it.
    return { status: 'ok', file, name: sanitizeFileName(`${job.title ?? 'video'}${file.extension}`) };
  }

  /**
   * Deletes a finished job and its file. The file goes first: if the process stops in between,
   * the job is still listed and can be removed again, so no file is left without an owner.
   */
  async remove(householdId: string, jobId: string): Promise<RemoveResult> {
    const job = await this.deps.repo.find(householdId, jobId);
    if (!job) return { status: 'not-found' };
    if (job.state === 'queued' || job.state === 'running') return { status: 'invalid-state', state: job.state };
    // Whatever the state: a cancel at the last moment can leave a file behind.
    await this.deps.files.remove(job.id);
    if (await this.deps.repo.remove(householdId, jobId, job.state)) return { status: 'ok' };
    const current = await this.stateAfterLostRace(householdId, jobId);
    return current.status === 'ok' ? { status: 'not-found' } : current;
  }

  async enqueue(householdId: string, sourceUrl: string, formatId: string): Promise<EnqueueResult> {
    if (!FORMAT_ID.test(formatId)) return { status: 'rejected', reason: 'format' };
    const check = validateSourceUrl(sourceUrl, this.deps.enabledProviders);
    if (!check.ok) return { status: 'rejected', reason: check.reason };

    const findExisting = async () =>
      (await this.deps.repo.list(householdId)).find(
        (job) => job.sourceUrl === check.url && job.formatId === formatId && DUPLICATE_STATES.has(job.state),
      );
    const existing = await findExisting();
    if (existing) return { status: 'rejected', reason: 'duplicate', jobId: existing.id };

    const now = this.deps.now();
    const job: DownloadJobRecord = {
      id: this.deps.newId(),
      householdId,
      sourceUrl: check.url,
      formatId,
      title: null,
      state: 'queued',
      attempt: 0,
      bytes: 0n,
      progress: null,
      failureReason: null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await this.deps.repo.insert(job);
    } catch (error) {
      // The same request at the same time: the unique index lets only one in.
      const winner = isUniqueViolation(error) ? await findExisting() : undefined;
      if (!winner) throw error;
      return { status: 'rejected', reason: 'duplicate', jobId: winner.id };
    }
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
    try {
      const queued = await this.deps.repo.transition(householdId, jobId, job.state, {
        state: 'queued',
        progress: null,
        failureReason: null,
        updatedAt,
      });
      if (!queued) return this.stateAfterLostRace(householdId, jobId);
    } catch (error) {
      // Another job for the same video and format is already active.
      if (isUniqueViolation(error)) return { status: 'duplicate' };
      throw error;
    }
    return { status: 'ok', job: { ...job, state: 'queued', progress: null, failureReason: null, updatedAt } };
  }
}
