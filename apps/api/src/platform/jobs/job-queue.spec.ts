import { describe, expect, it } from 'vitest';
import { InMemoryJobQueue } from './in-memory-job-queue';

const t0 = new Date('2026-12-24T08:00:00Z');

describe('InMemoryJobQueue', () => {
  it('claims a due job once, then nothing until it is completed or fails', () => {
    const q = new InMemoryJobQueue();
    q.enqueue({ householdId: 'h1', kind: 'price-tracking.refresh', payload: { itemId: 'a' }, runAfter: t0 });
    expect(q.claimNext(t0)?.payload).toEqual({ itemId: 'a' });
    expect(q.claimNext(t0)).toBeNull();
  });

  it('does not claim a job before its time', () => {
    const q = new InMemoryJobQueue();
    q.enqueue({ householdId: 'h1', kind: 'k', payload: {}, runAfter: new Date(t0.getTime() + 60_000) });
    expect(q.claimNext(t0)).toBeNull();
  });

  it('reschedules a failed job with backoff, and dead-letters it after the last attempt', () => {
    const q = new InMemoryJobQueue();
    const id = q.enqueue({ householdId: 'h1', kind: 'k', payload: {}, runAfter: t0 });
    let now = t0;
    for (let attempt = 1; attempt < 5; attempt++) {
      const job = q.claimNext(now);
      expect(job?.id).toBe(id);
      q.fail(id, 'rate-limited', now);
      expect(q.status(id)).toBe('queued');
      now = new Date(now.getTime() + 61 * 60_000);
    }
    q.claimNext(now);
    q.fail(id, 'rate-limited', now);
    expect(q.status(id)).toBe('dead');
  });

  it('completed jobs are never claimed again', () => {
    const q = new InMemoryJobQueue();
    const id = q.enqueue({ householdId: 'h1', kind: 'k', payload: {}, runAfter: t0 });
    q.claimNext(t0);
    q.complete(id);
    expect(q.status(id)).toBe('done');
    expect(q.claimNext(new Date(t0.getTime() + 999_999_999))).toBeNull();
  });

  it('gives back a job whose worker died, and only that one', () => {
    const q = new InMemoryJobQueue();
    const id = q.enqueue({ householdId: 'h1', kind: 'k', payload: {}, runAfter: t0 });
    q.claimNext(t0);
    expect(q.releaseStale(t0, t0)).toBe(0);
    const later = new Date(t0.getTime() + 60_000);
    expect(q.releaseStale(later, later)).toBe(1);
    expect(q.claimNext(later)).toMatchObject({ id, attempts: 2, lastError: 'worker-lost' });
  });

  it('ignores a failure reported for a job that is already done', () => {
    const q = new InMemoryJobQueue();
    const id = q.enqueue({ householdId: 'h1', kind: 'k', payload: {}, runAfter: t0 });
    q.claimNext(t0);
    q.complete(id);
    q.fail(id, 'late', t0);
    expect(q.status(id)).toBe('done');
  });
});
