/** The PostgreSQL job queue against a real database: concurrency, retries and lost workers. Synthetic data only. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { PostgresJobQueue } from '../../src/platform/jobs/postgres-job-queue';
import { MAX_ATTEMPTS, retryDelayMs } from '../../src/platform/jobs/retry-policy';

const { prisma } = connect();
const queue = new PostgresJobQueue(prisma);
const t0 = new Date('2026-12-25T08:00:00.000Z');
const after = (ms: number) => new Date(t0.getTime() + ms);
let householdId: string;

beforeAll(async () => {
  householdId = (await makeHousehold(prisma, 'JobQueue')).householdId;
});
beforeEach(async () => {
  await prisma.backgroundJob.deleteMany();
});
afterAll(async () => {
  await prisma.backgroundJob.deleteMany();
  await prisma.$disconnect();
});

const enqueue = (n: number, runAfter = t0) => queue.enqueue({ householdId, kind: 'test', payload: { n }, runAfter });
const stored = (id: string) => prisma.backgroundJob.findUniqueOrThrow({ where: { id } });

describe('PostgresJobQueue', () => {
  it('claims the oldest due job, and nothing before its time', async () => {
    await enqueue(2, after(1000));
    const oldest = await enqueue(1);
    expect(await queue.claimNext(after(-1))).toBeNull();
    expect(await queue.claimNext(after(500))).toMatchObject({ id: oldest, householdId, payload: { n: 1 }, attempts: 1, status: 'running' });
    expect(await queue.claimNext(after(500))).toBeNull();
  });

  it('gives a worker only the kinds it names, and releases only those', async () => {
    await enqueue(1);
    const own = await queue.enqueue({ householdId, kind: 'other', payload: {}, runAfter: after(5) });
    expect(await queue.claimNext(after(10), ['other'])).toMatchObject({ id: own });
    expect(await queue.claimNext(after(10), ['other'])).toBeNull();
    const test = await queue.claimNext(after(10), ['test']);
    expect(await queue.releaseStale(after(20), after(20), ['other'])).toBe(1);
    expect(await stored(own)).toMatchObject({ status: 'queued', lastError: 'worker-lost' });
    expect(await stored(test?.id ?? '')).toMatchObject({ status: 'running' });
  });

  it('concurrent workers never take the same job', async () => {
    for (let n = 0; n < 12; n++) await enqueue(n);
    const claimed = await Promise.all(Array.from({ length: 12 }, () => queue.claimNext(t0)));
    const ids = claimed.filter((job) => job !== null).map((job) => job.id);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('skips a job another transaction holds, without waiting for it', async () => {
    const first = await enqueue(1);
    const second = await enqueue(2, after(1));
    await prisma.$transaction(async (tx) => {
      expect(await new PostgresJobQueue(tx as never).claimNext(after(10))).toMatchObject({ id: first });
      expect(await queue.claimNext(after(10))).toMatchObject({ id: second });
    });
  });

  it('retries a failure with backoff and dead-letters it after the last attempt', async () => {
    const id = await enqueue(1);
    let now = t0;
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      await queue.claimNext(now);
      await queue.fail(id, 'rate-limited', now);
      const next = new Date(now.getTime() + retryDelayMs(attempt));
      expect(await stored(id)).toMatchObject({ status: 'queued', runAfter: next, lastError: 'rate-limited', startedAt: null });
      now = next;
    }
    await queue.claimNext(now);
    await queue.fail(id, 'rate-limited', now);
    expect((await stored(id)).status).toBe('dead');
    expect(await queue.claimNext(after(1e10))).toBeNull();
  });

  it('a completed job is not claimed again, and a late failure does not reopen it', async () => {
    const id = await enqueue(1);
    await queue.claimNext(t0);
    await queue.complete(id);
    await queue.fail(id, 'late', t0);
    expect((await stored(id)).status).toBe('done');
    expect(await queue.claimNext(after(1e10))).toBeNull();
  });

  it('gives back the job of a worker that died, but not one still within its time', async () => {
    const lost = await enqueue(1);
    const alive = await enqueue(2, after(60_000));
    await queue.claimNext(t0);
    await queue.claimNext(after(60_000));
    expect(await queue.releaseStale(after(30_000), after(70_000))).toBe(1);
    expect(await stored(lost)).toMatchObject({ status: 'queued', lastError: 'worker-lost', runAfter: after(70_000) });
    expect((await stored(alive)).status).toBe('running');
  });

  it('is stored or undone together with the business write', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await queue.enqueue({ householdId, kind: 'test', payload: {}, runAfter: t0 }, tx);
        throw new Error('synthetic rollback');
      }),
    ).rejects.toThrow('synthetic rollback');
    expect(await prisma.backgroundJob.count()).toBe(0);
  });

  it('puts a deferred job back for later without using an attempt', async () => {
    const id = await enqueue(1);
    await queue.claimNext(t0);

    await queue.defer(id, after(60_000));

    expect(await stored(id)).toMatchObject({ status: 'queued', attempts: 0, startedAt: null, lastError: null, runAfter: after(60_000) });
    expect(await queue.claimNext(after(59_000))).toBeNull();
    expect(await queue.claimNext(after(60_000))).toMatchObject({ id, attempts: 1 });
  });
});
