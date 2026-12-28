import { describe, expect, it } from 'vitest';
import { DownloadWorker, DownloadWorkerLoop, type QueuedRef } from './download-worker';

const A1 = { householdId: 'house-a', jobId: 'job-1' };
const A2 = { householdId: 'house-a', jobId: 'job-2' };
const B1 = { householdId: 'house-b', jobId: 'job-3' };

/** Queue fake: returns the refs it was given, in order, up to the limit. */
function queue(refs: QueuedRef[]) {
  const asked: number[] = [];
  return {
    asked,
    nextQueued: (limit: number) => {
      asked.push(limit);
      return Promise.resolve(refs.slice(0, limit));
    },
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('DownloadWorker.tick', () => {
  it('starts queued jobs up to the concurrency limit and no more', async () => {
    const started: string[] = [];
    const q = queue([A1, A2, B1]);
    const worker = new DownloadWorker({
      nextQueued: q.nextQueued,
      execute: (_h, jobId) => {
        started.push(jobId);
        return new Promise(() => undefined); // stays running
      },
      concurrency: 2,
      onError: () => undefined,
    });

    expect(await worker.tick()).toBe(2);
    expect(started).toEqual(['job-1', 'job-2']);
    expect(worker.active).toBe(2);
    expect(await worker.tick()).toBe(0); // no free slot, the queue is not even asked
    expect(q.asked).toEqual([2]);
  });

  it('does not start again a job that is still running in this process', async () => {
    const started: string[] = [];
    const gate = deferred();
    // The database still shows job-1 as queued while it runs (the executor marks it running),
    // so the second query returns it again next to job-2.
    let call = 0;
    const worker = new DownloadWorker({
      nextQueued: () => {
        call += 1;
        return Promise.resolve(call === 1 ? [A1] : [A1, A2]);
      },
      execute: async (_h, jobId) => {
        started.push(jobId);
        await gate.promise;
      },
      concurrency: 2,
      onError: () => undefined,
    });

    expect(await worker.tick()).toBe(1);
    expect(await worker.tick()).toBe(1);
    gate.resolve();
    await worker.idle();
    expect(started).toEqual(['job-1', 'job-2']);
  });

  it('counts a failing execution as an error and keeps the other jobs running', async () => {
    const errors: string[] = [];
    const worker = new DownloadWorker({
      nextQueued: queue([A1, A2]).nextQueued,
      execute: (_h, jobId) => (jobId === 'job-1' ? Promise.reject(new Error('https://loja.example/?token=secret')) : Promise.resolve()),
      concurrency: 2,
      onError: (reason) => errors.push(reason),
    });

    expect(await worker.tick()).toBe(2);
    await worker.idle();
    expect(errors).toEqual(['execute-failed']); // the fixed code only, never the raw message
    expect(worker.active).toBe(0);
  });

  it('starts nothing when the queue is empty', async () => {
    const worker = new DownloadWorker({
      nextQueued: queue([]).nextQueued,
      execute: () => Promise.resolve(),
      concurrency: 3,
      onError: () => undefined,
    });
    expect(await worker.tick()).toBe(0);
  });
});

describe('DownloadWorkerLoop', () => {
  function loopWith(overrides: Partial<ConstructorParameters<typeof DownloadWorkerLoop>[0]> = {}) {
    const calls: string[] = [];
    const worker = new DownloadWorker({
      nextQueued: () => {
        calls.push('tick');
        return Promise.resolve([]);
      },
      execute: () => Promise.resolve(),
      concurrency: 1,
      onError: () => undefined,
    });
    const loop = new DownloadWorkerLoop({
      worker,
      sweep: () => {
        calls.push('sweep');
        return Promise.resolve([]);
      },
      paused: () => false,
      interrupt: () => calls.push('interrupt'),
      beginWork: () => {
        calls.push('begin');
        return () => calls.push('end');
      },
      intervalMs: 60_000,
      onError: () => undefined,
      ...overrides,
    });
    return { loop, calls };
  }

  it('sweeps temporary files once before the first pass, then only ticks', async () => {
    const { loop, calls } = loopWith();
    await loop.run();
    await loop.run();
    expect(calls).toEqual(['begin', 'sweep', 'tick', 'end', 'begin', 'tick', 'end']);
  });

  it('retries the sweep after a failure and does not tick on a failed pass', async () => {
    const errors: string[] = [];
    let fail = true;
    const { loop, calls } = loopWith({
      sweep: () => {
        calls.push('sweep');
        if (fail) return Promise.reject(new Error('EACCES /private/dir'));
        return Promise.resolve([]);
      },
      onError: (reason) => errors.push(reason),
    });

    await loop.run();
    expect(errors).toEqual(['pass-failed']);
    expect(calls).not.toContain('tick');
    fail = false;
    await loop.run();
    expect(calls.filter((c) => c === 'sweep')).toHaveLength(2);
    expect(calls).toContain('tick');
  });

  it('does nothing while the application is paused for maintenance', async () => {
    const { loop, calls } = loopWith({ paused: () => true });
    await loop.run();
    // It only asks the running downloads to stop, so maintenance does not wait for them.
    expect(calls).toEqual(['interrupt']);
  });

  it('does not overlap a pass that is still running', async () => {
    const gate = deferred();
    const { loop, calls } = loopWith({
      sweep: async () => {
        calls.push('sweep');
        await gate.promise;
        return [];
      },
    });

    const first = loop.run();
    const second = loop.run();
    gate.resolve();
    await Promise.all([first, second]);
    expect(calls.filter((c) => c === 'sweep')).toHaveLength(1);
  });

  it('starts and stops its timer', async () => {
    const { loop } = loopWith();
    loop.start();
    loop.stop();
    await Promise.resolve();
  });
});
