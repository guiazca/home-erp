import { describe, expect, it } from 'vitest';
import { InMemoryJobQueue } from '../../../platform/jobs/in-memory-job-queue';
import { FETCH_ITEM_JOB } from '../application/price-tracking.service';
import { DeferJob, drainQueue, type JobHandlers } from '../../../platform/jobs/drain-queue';
import { runFetchItemJob } from './fetch-item';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const ITEM_A = '0190b0a0-0000-7000-8000-0000000000a1';
const NOW = new Date('2026-12-26T10:00:00Z');

function queueWith(...kinds: Array<{ householdId: string; kind: string; payload: unknown }>): InMemoryJobQueue {
  const queue = new InMemoryJobQueue();
  for (const job of kinds) queue.enqueue({ ...job, runAfter: NOW });
  return queue;
}

describe('drainQueue', () => {
  it('runs every due job with the handler of its kind and marks it done', async () => {
    const queue = queueWith(
      { householdId: HOUSE_A, kind: 'k.one', payload: { n: 1 } },
      { householdId: HOUSE_B, kind: 'k.one', payload: { n: 2 } },
    );
    const seen: Array<[string, unknown]> = [];
    const handlers: JobHandlers = {
      'k.one': (job) => {
        seen.push([job.householdId, job.payload]);
        return Promise.resolve('done');
      },
    };

    const summary = await drainQueue(queue, handlers, () => NOW, 10);

    expect(summary).toEqual({ done: 2, failed: 0 });
    expect(seen).toEqual([
      [HOUSE_A, { n: 1 }],
      [HOUSE_B, { n: 2 }],
    ]);
    expect(queue.claimNext(NOW)).toBeNull();
  });

  it('records a fixed reason, never the raw error message, and leaves the job to be retried', async () => {
    const queue = queueWith({ householdId: HOUSE_A, kind: 'k.boom', payload: {} });
    const handlers: JobHandlers = {
      'k.boom': () => Promise.reject(new Error('https://loja.example/secret?token=abc')),
    };

    const summary = await drainQueue(queue, handlers, () => NOW, 10);
    const stored = queue.claimNext(new Date(NOW.getTime() + 3_600_000));

    expect(summary).toEqual({ done: 0, failed: 1 });
    expect(stored?.lastError).toBe('handler-failed');
    expect(JSON.stringify(stored)).not.toContain('token=abc');
  });

  it('leaves a job of another kind in the queue for the application that owns it', async () => {
    const queue = queueWith({ householdId: HOUSE_A, kind: 'k.other', payload: {} }, { householdId: HOUSE_A, kind: 'k.one', payload: {} });

    const summary = await drainQueue(queue, { 'k.one': () => Promise.resolve(null) }, () => NOW, 10);

    expect(summary).toEqual({ done: 1, failed: 0 });
    expect(queue.claimNext(NOW)).toMatchObject({ kind: 'k.other', attempts: 1, lastError: null });
  });

  it('stops after the batch limit, leaving the other due jobs queued', async () => {
    const queue = queueWith(
      { householdId: HOUSE_A, kind: 'k.one', payload: {} },
      { householdId: HOUSE_A, kind: 'k.one', payload: {} },
      { householdId: HOUSE_A, kind: 'k.one', payload: {} },
    );
    const handlers: JobHandlers = { 'k.one': () => Promise.resolve(null) };

    const summary = await drainQueue(queue, handlers, () => NOW, 2);

    expect(summary.done).toBe(2);
    expect(queue.claimNext(NOW)).not.toBeNull();
  });

  it('rejects a batch limit below one', async () => {
    await expect(drainQueue(new InMemoryJobQueue(), {}, () => NOW, 0)).rejects.toThrow('batch limit');
  });

  it('runs a fetch-item job for the household of the job only', async () => {
    const queue = queueWith({ householdId: HOUSE_A, kind: FETCH_ITEM_JOB, payload: { itemId: ITEM_A } });
    const calls: Array<[string, string]> = [];
    const handlers: JobHandlers = {
      [FETCH_ITEM_JOB]: (job) =>
        runFetchItemJob(job, (household, item) => {
          calls.push([household, item]);
          return Promise.resolve({ ok: true });
        }),
    };

    const summary = await drainQueue(queue, handlers, () => NOW, 10);

    expect(summary.done).toBe(1);
    expect(calls).toEqual([[HOUSE_A, ITEM_A]]);
  });
});

describe('drainQueue with deferred jobs', () => {
  it('puts a deferred job back for later without using an attempt, and it does not fill the batch', async () => {
    const queue = queueWith({ householdId: HOUSE_A, kind: 'k.wait', payload: {} }, { householdId: HOUSE_A, kind: 'k.run', payload: {} });
    const retryAt = new Date(NOW.getTime() + 60_000);
    const handlers: JobHandlers = {
      'k.wait': () => Promise.reject(new DeferJob(retryAt)),
      'k.run': () => Promise.resolve('done'),
    };

    const summary = await drainQueue(queue, handlers, () => NOW, 1);

    expect(summary).toEqual({ done: 1, failed: 0 });
    expect(queue.claimNext(NOW)).toBeNull();
    expect(queue.claimNext(retryAt)).toMatchObject({ kind: 'k.wait', attempts: 1, lastError: null });
  });
});
