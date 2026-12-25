import { describe, expect, it } from 'vitest';
import { DownloadFailure, type DownloadPort, JobRunner } from './job-runner';

const POLICY = { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 10_000 };

function clock(start = 0) {
  let now = start;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

type Behaviour = (attempt: number, signal: AbortSignal) => Promise<{ bytes: bigint }>;

function fakePort(behaviour: Behaviour) {
  const calls: { sourceUrl: string; attempt: number; maxBytes: bigint }[] = [];
  const attemptsById = new Map<string, number>();
  const port: DownloadPort = {
    download: ({ sourceUrl, maxBytes, signal }) => {
      const attempt = (attemptsById.get(sourceUrl) ?? 0) + 1;
      attemptsById.set(sourceUrl, attempt);
      calls.push({ sourceUrl, attempt, maxBytes });
      return behaviour(attempt, signal);
    },
  };
  return { port, calls };
}

const ok =
  (bytes: bigint): Behaviour =>
  () =>
    Promise.resolve({ bytes });

function runner(port: DownloadPort, opts: { maxConcurrency?: number; storageLimitBytes?: bigint; now?: () => number } = {}) {
  return new JobRunner({
    download: port,
    maxConcurrency: opts.maxConcurrency ?? 2,
    retryPolicy: POLICY,
    storageLimitBytes: opts.storageLimitBytes ?? 1_000n,
    now: opts.now ?? (() => 0),
  });
}

describe('JobRunner', () => {
  it('starts queued jobs FIFO up to the concurrency limit', async () => {
    const { port, calls } = fakePort(ok(10n));
    const jobs = runner(port, { maxConcurrency: 2 });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });
    jobs.enqueue({ id: 'b', sourceUrl: 'https://b', formatId: 'mp4' });
    jobs.enqueue({ id: 'c', sourceUrl: 'https://c', formatId: 'mp4' });

    const started = jobs.tick();
    expect(jobs.get('a')?.state).toBe('running');
    expect(jobs.get('b')?.state).toBe('running');
    expect(jobs.get('c')?.state).toBe('queued');

    await started;
    expect(calls.map((c) => c.sourceUrl)).toEqual(['https://a', 'https://b']);
    expect(jobs.get('a')?.state).toBe('completed');
    expect(jobs.get('c')?.state).toBe('queued');
  });

  it('counts completed bytes against the storage limit for later jobs', async () => {
    const { port, calls } = fakePort(ok(600n));
    const jobs = runner(port, { maxConcurrency: 1, storageLimitBytes: 1_000n });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });
    jobs.enqueue({ id: 'b', sourceUrl: 'https://b', formatId: 'mp4' });

    await jobs.tick();
    await jobs.tick();

    expect(calls[0]?.maxBytes).toBe(1_000n);
    expect(calls[1]?.maxBytes).toBe(400n);
  });

  it('fails a job with storage-full when the result exceeds the remaining budget', async () => {
    const { port } = fakePort(ok(2_000n));
    const jobs = runner(port, { storageLimitBytes: 1_000n });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    await jobs.tick();

    expect(jobs.get('a')).toMatchObject({ state: 'failed', failure: 'storage-full' });
  });

  it('re-queues a transient failure after the backoff delay and completes on retry', async () => {
    const t = clock();
    const { port, calls } = fakePort((attempt) =>
      attempt === 1 ? Promise.reject(new DownloadFailure('network')) : Promise.resolve({ bytes: 5n }),
    );
    const jobs = runner(port, { now: t.now });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    await jobs.tick();
    expect(jobs.get('a')).toMatchObject({ state: 'queued', attempt: 1, notBefore: 1000 });

    await jobs.tick();
    expect(calls).toHaveLength(1);

    t.advance(1000);
    await jobs.tick();
    expect(jobs.get('a')?.state).toBe('completed');
    expect(calls.map((c) => c.attempt)).toEqual([1, 2]);
  });

  it('does not retry permanent failures', async () => {
    const { port, calls } = fakePort(() => Promise.reject(new DownloadFailure('invalid-source')));
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    await jobs.tick();

    expect(calls).toHaveLength(1);
    expect(jobs.get('a')).toMatchObject({ state: 'failed', failure: 'invalid-source' });
  });

  it('marks a job failed after the last allowed attempt', async () => {
    const t = clock();
    const { port, calls } = fakePort(() => Promise.reject(new DownloadFailure('provider-unavailable')));
    const jobs = runner(port, { now: t.now });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    for (let i = 0; i < 5; i++) {
      await jobs.tick();
      t.advance(10_000);
    }

    expect(calls).toHaveLength(POLICY.maxAttempts);
    expect(jobs.get('a')).toMatchObject({ state: 'failed', failure: 'provider-unavailable' });
  });

  it('treats unexpected errors as transient provider failures', async () => {
    const t = clock();
    const { port, calls } = fakePort(() => Promise.reject(new Error('boom')));
    const jobs = runner(port, { now: t.now });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    await jobs.tick();

    expect(calls).toHaveLength(1);
    expect(jobs.get('a')).toMatchObject({ state: 'queued', failure: 'provider-unavailable' });
  });

  it('cancels a queued job without starting it', () => {
    const { port, calls } = fakePort(ok(1n));
    const jobs = runner(port, { maxConcurrency: 1 });
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    expect(jobs.cancel('a')).toBe(true);
    expect(jobs.get('a')?.state).toBe('cancelled');
    expect(calls).toHaveLength(0);
  });

  it('aborts a running job and ignores its late result', async () => {
    let release: (v: { bytes: bigint }) => void = () => {};
    const { port } = fakePort(
      (_attempt, signal) =>
        new Promise((resolve, reject) => {
          release = resolve;
          signal.addEventListener('abort', () => reject(new DownloadFailure('cancelled')));
        }),
    );
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    const started = jobs.tick();
    expect(jobs.cancel('a')).toBe(true);
    await started;
    release({ bytes: 1n });

    expect(jobs.get('a')?.state).toBe('cancelled');
  });

  it('does not cancel a completed job', async () => {
    const { port } = fakePort(ok(1n));
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });
    await jobs.tick();

    expect(jobs.cancel('a')).toBe(false);
    expect(jobs.get('a')?.state).toBe('completed');
  });

  it('re-queues a failed or cancelled job on retry and rejects other states', async () => {
    const { port } = fakePort(() => Promise.reject(new DownloadFailure('invalid-source')));
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });
    await jobs.tick();

    expect(jobs.retry('a')).toBe(true);
    expect(jobs.get('a')).toMatchObject({ state: 'queued', attempt: 0, failure: undefined });
    expect(jobs.retry('a')).toBe(false);
  });

  it('rejects duplicate job ids', () => {
    const { port } = fakePort(ok(1n));
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    expect(() => jobs.enqueue({ id: 'a', sourceUrl: 'https://b', formatId: 'mp4' })).toThrow(/already exists/);
  });

  it('rejects an invalid concurrency limit', () => {
    const { port } = fakePort(ok(1n));
    expect(() => runner(port, { maxConcurrency: 0 })).toThrow(RangeError);
  });
});
