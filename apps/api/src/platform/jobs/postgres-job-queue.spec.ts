import { describe, expect, it } from 'vitest';
import { PostgresJobQueue, type SqlRunner } from './postgres-job-queue';
import { MAX_ATTEMPTS, retryDelayMs } from './retry-policy';

const t0 = new Date('2026-12-25T08:00:00Z');

type Call = { sql: string; params: unknown[] };

function call(calls: Call[], index: number): Call {
  const found = calls[index];
  if (!found) throw new Error(`no SQL statement at index ${index}`);
  return found;
}

/** Scripted SQL runner: records every statement and returns the queued results in order. */
function fakeRunner(results: unknown[][] = []) {
  const calls: Call[] = [];
  const runner: SqlRunner = {
    query<R>(sql: string, params: unknown[]) {
      calls.push({ sql, params });
      return Promise.resolve((results.shift() ?? []) as R[]);
    },
    async transaction<T>(work: (tx: SqlRunner) => Promise<T>) {
      return work(runner);
    },
  };
  return { runner, calls };
}

describe('PostgresJobQueue', () => {
  it('claims the oldest due job with SKIP LOCKED so two workers never take the same row', async () => {
    const { runner, calls } = fakeRunner([
      [{ id: 'j1', kind: 'price-tracking.refresh', payload: { itemId: 'a' }, runAfter: t0, attempts: 1, status: 'running', lastError: null }],
    ]);
    const queue = new PostgresJobQueue(runner);

    const job = await queue.claimNext(t0);

    expect(job?.id).toBe('j1');
    expect(job?.attempts).toBe(1);
    expect(call(calls, 0).sql).toMatch(/FOR UPDATE SKIP LOCKED/);
    expect(call(calls, 0).sql).toMatch(/ORDER BY "runAfter"/);
    expect(call(calls, 0).params).toContainEqual(t0);
  });

  it('returns null when no job is due', async () => {
    const { runner } = fakeRunner([[]]);
    expect(await new PostgresJobQueue(runner).claimNext(t0)).toBeNull();
  });

  it('enqueues with status queued and the given run time', async () => {
    const { runner, calls } = fakeRunner([[{ id: 'j9' }]]);
    const id = await new PostgresJobQueue(runner).enqueue({
      kind: 'k',
      payload: { itemId: 'a' },
      runAfter: t0,
    });

    expect(id).toBe('j9');
    expect(call(calls, 0).sql).toMatch(/INSERT INTO/);
    expect(call(calls, 0).params).toEqual(expect.arrayContaining(['k', t0]));
  });

  it('marks a completed job as done', async () => {
    const { runner, calls } = fakeRunner([[]]);
    await new PostgresJobQueue(runner).complete('j1');

    expect(call(calls, 0).sql).toMatch(/SET status = 'done'/);
    expect(call(calls, 0).params).toContain('j1');
  });

  it('reschedules a failed job with the backoff delay while attempts remain', async () => {
    const { runner, calls } = fakeRunner([[{ attempts: 2 }], []]);
    await new PostgresJobQueue(runner).fail('j1', 'rate-limited', t0);

    const expectedRunAfter = new Date(t0.getTime() + retryDelayMs(2));
    const update = call(calls, calls.length - 1);
    expect(update.sql).toMatch(/SET status = 'queued'/);
    expect(update.params).toContainEqual(expectedRunAfter);
    expect(update.params).toContain('rate-limited');
  });

  it('dead-letters a job that has used its last attempt', async () => {
    const { runner, calls } = fakeRunner([[{ attempts: MAX_ATTEMPTS }], []]);
    await new PostgresJobQueue(runner).fail('j1', 'rate-limited', t0);

    expect(call(calls, calls.length - 1).sql).toMatch(/SET status = 'dead'/);
  });

  it('ignores failure for an unknown job id', async () => {
    const { runner, calls } = fakeRunner([[]]);
    await new PostgresJobQueue(runner).fail('missing', 'x', t0);

    expect(calls).toHaveLength(1);
  });
});
