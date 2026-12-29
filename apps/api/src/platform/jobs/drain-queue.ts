import type { Job } from './in-memory-job-queue';

/** The part of the job queue a worker needs. Both the in-memory and the PostgreSQL queue fit it. */
export type DrainableQueue = {
  /** Only jobs of the given kinds: each application drains its own work from the shared queue. */
  claimNext(now: Date, kinds: readonly string[]): Job | null | Promise<Job | null>;
  complete(id: string): void | Promise<void>;
  fail(id: string, error: string, now: Date): void | Promise<void>;
  /** Puts a claimed job back for later. The run does not count as an attempt. */
  defer(id: string, runAfter: Date): void | Promise<void>;
};

/** A handler throws this when the job cannot run yet, for example because its store was just read. */
export class DeferJob extends Error {
  constructor(readonly runAfter: Date) {
    super('job deferred');
  }
}

export type JobHandler = (job: Job) => Promise<unknown>;
export type JobHandlers = Record<string, JobHandler>;

export type DrainSummary = {
  done: number;
  /** The handler threw. The queue decides between a retry and a dead job. */
  failed: number;
};

/** Fixed reason stored on the job. Raw error messages may hold URLs or payload data, so they are never stored. */
export const HANDLER_FAILED = 'handler-failed';

/**
 * Claims and runs at most `batchLimit` due jobs of the kinds in `handlers`, one after another. Jobs of
 * other kinds stay in the queue for the application that owns them. A deferred job does not fill
 * the batch, so one busy store never holds back the others. A failing job never stops
 * the batch: it is handed back to the queue with a fixed reason, and the next job runs.
 * Delivery is at least once (ADR-0011), so every handler must be safe to run twice.
 */
export async function drainQueue(
  queue: DrainableQueue,
  handlers: JobHandlers,
  clock: () => Date,
  batchLimit: number,
): Promise<DrainSummary> {
  if (!Number.isInteger(batchLimit) || batchLimit < 1) {
    throw new Error('batch limit must be at least 1');
  }

  const summary: DrainSummary = { done: 0, failed: 0 };
  const kinds = Object.keys(handlers);
  while (summary.done + summary.failed < batchLimit) {
    const job = await queue.claimNext(clock(), kinds);
    if (job === null) break;

    try {
      // `kinds` are the own keys of `handlers`, so a claimed job always has one.
      await handlers[job.kind]!(job);
      await queue.complete(job.id);
      summary.done += 1;
    } catch (error) {
      if (error instanceof DeferJob) {
        await queue.defer(job.id, error.runAfter);
        continue;
      }
      summary.failed += 1;
      await queue.fail(job.id, HANDLER_FAILED, clock());
    }
  }
  return summary;
}
