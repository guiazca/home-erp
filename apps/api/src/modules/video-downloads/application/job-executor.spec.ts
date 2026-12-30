import { describe, expect, it } from 'vitest';
import { DownloadFailure, type DownloadPort, type DownloadRequest } from './download-port';
import { DownloadJobExecutor } from './job-executor';
import { InMemoryDownloadJobRepository } from './in-memory-job-repository';
import type { DownloadJobRecord } from './job-service';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const NOW = new Date('2026-12-26T10:00:00Z');
const LIMIT = 1_000n;

function queuedJob(overrides: Partial<DownloadJobRecord> = {}): DownloadJobRecord {
  return {
    id: 'job-1',
    householdId: HOUSE_A,
    sourceUrl: 'https://www.youtube.com/watch?v=abc123',
    formatId: 'video-720',
    title: null,
    state: 'queued',
    attempt: 0,
    bytes: 0n,
    progress: null,
    failureReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function setup(download: DownloadPort['download'], jobs: DownloadJobRecord[] = [queuedJob()]) {
  const repo = new InMemoryDownloadJobRepository();
  for (const job of jobs) repo.jobs.set(job.id, job);
  const calls: DownloadRequest[] = [];
  const port: DownloadPort = {
    download: (request) => {
      calls.push(request);
      return download(request);
    },
  };
  const executor = new DownloadJobExecutor({ repo, download: port, maxBytesPerJob: LIMIT, now: () => NOW });
  return { repo, executor, calls };
}

describe('DownloadJobExecutor.execute', () => {
  it('runs a queued job, records its size and marks it completed', async () => {
    const { executor, repo, calls } = setup(() => Promise.resolve({ bytes: 400n }));

    const result = await executor.execute(HOUSE_A, 'job-1');

    expect(result).toEqual({ status: 'completed', bytes: 400n });
    expect(calls).toEqual([expect.objectContaining({ sourceUrl: queuedJob().sourceUrl, formatId: 'video-720', maxBytes: LIMIT })]);
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'completed', attempt: 1, bytes: 400n, failureReason: null });
  });

  it('records the domain failure reason of a transient adapter failure', async () => {
    const { executor, repo } = setup(() => Promise.reject(new DownloadFailure('network')));

    const result = await executor.execute(HOUSE_A, 'job-1');

    expect(result).toEqual({ status: 'failed', reason: 'network' });
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'failed', attempt: 1, failureReason: 'network' });
  });

  it('treats an unexpected adapter error as provider-unavailable and never leaks its message', async () => {
    const { executor, repo } = setup(() => Promise.reject(new Error('spawn /secret/path ENOENT')));

    const result = await executor.execute(HOUSE_A, 'job-1');

    expect(result).toEqual({ status: 'failed', reason: 'provider-unavailable' });
    expect(repo.jobs.get('job-1')?.failureReason).toBe('provider-unavailable');
    expect(Object.values(repo.jobs.get('job-1')!).some((v) => typeof v === 'string' && v.includes('secret'))).toBe(false);
  });

  it('fails with storage-full when the adapter reports more bytes than the per-job limit', async () => {
    const { executor, repo } = setup(() => Promise.resolve({ bytes: LIMIT + 1n }));

    const result = await executor.execute(HOUSE_A, 'job-1');

    expect(result).toEqual({ status: 'failed', reason: 'storage-full' });
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'failed', bytes: 0n, failureReason: 'storage-full' });
  });

  it('does not run a job that belongs to another household', async () => {
    const { executor, calls, repo } = setup(() => Promise.resolve({ bytes: 1n }));

    const result = await executor.execute(HOUSE_B, 'job-1');

    expect(result).toEqual({ status: 'not-found' });
    expect(calls).toHaveLength(0);
    expect(repo.jobs.get('job-1')?.state).toBe('queued');
  });

  it.each(['running', 'completed', 'failed', 'cancelled'] as const)('refuses to start a %s job', async (state) => {
    const { executor, calls } = setup(() => Promise.resolve({ bytes: 1n }), [queuedJob({ state })]);

    const result = await executor.execute(HOUSE_A, 'job-1');

    expect(result).toEqual({ status: 'invalid-state', state });
    expect(calls).toHaveLength(0);
  });

  it('counts a re-run as a new attempt after a failed job is re-queued', async () => {
    const { executor, repo } = setup(() => Promise.reject(new DownloadFailure('network')));
    await executor.execute(HOUSE_A, 'job-1');
    repo.jobs.set('job-1', { ...repo.jobs.get('job-1')!, state: 'queued' });

    await executor.execute(HOUSE_A, 'job-1');

    expect(repo.jobs.get('job-1')?.attempt).toBe(2);
  });
});

describe('DownloadJobExecutor.cancelRunning', () => {
  /** Adapter that stays in flight until its signal aborts, like a real transfer. */
  function hangingDownload() {
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const download: DownloadPort['download'] = (request) => {
      markStarted();
      return new Promise((_, reject) => {
        request.signal.addEventListener('abort', () => reject(new Error('aborted by the caller')));
      });
    };
    return { download, started };
  }

  it('aborts the in-flight download and keeps the job cancelled', async () => {
    const { download, started } = hangingDownload();
    const { executor, repo } = setup(download);

    const pending = executor.execute(HOUSE_A, 'job-1');
    await started;
    const cancel = await executor.cancelRunning(HOUSE_A, 'job-1');

    expect(cancel).toEqual({ status: 'ok' });
    expect(await pending).toEqual({ status: 'cancelled' });
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'cancelled', failureReason: null });
  });

  it('does not overwrite a cancelled job when the adapter resolves late with bytes', async () => {
    let finish: (value: { bytes: bigint }) => void = () => undefined;
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const { executor, repo } = setup(
      () =>
        new Promise((resolve) => {
          markStarted();
          finish = resolve;
        }),
    );

    const pending = executor.execute(HOUSE_A, 'job-1');
    await started;
    await executor.cancelRunning(HOUSE_A, 'job-1');
    finish({ bytes: 400n });

    expect(await pending).toEqual({ status: 'cancelled' });
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'cancelled', bytes: 0n });
  });

  it('reports not-running for a job this process is not downloading', async () => {
    const { executor, repo } = setup(() => Promise.resolve({ bytes: 1n }));

    expect(await executor.cancelRunning(HOUSE_A, 'job-1')).toEqual({ status: 'not-running' });
    expect(repo.jobs.get('job-1')?.state).toBe('queued');
  });

  it('never cancels a job of another household', async () => {
    const { download, started } = hangingDownload();
    const { executor, repo } = setup(download);

    const pending = executor.execute(HOUSE_A, 'job-1');
    await started;

    expect(await executor.cancelRunning(HOUSE_B, 'job-1')).toEqual({ status: 'not-running' });
    expect(repo.jobs.get('job-1')?.state).toBe('running');
    await executor.cancelRunning(HOUSE_A, 'job-1');
    await pending;
  });

  it('puts an interrupted download back in the queue', async () => {
    const { download, started } = hangingDownload();
    const { executor, repo } = setup(download);

    const pending = executor.execute(HOUSE_A, 'job-1');
    await started;
    executor.interruptRunning();

    expect(await pending).toEqual({ status: 'requeued' });
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'queued', failureReason: null });
  });

  it('completes a download that had already finished when it was interrupted', async () => {
    let finish: (value: { bytes: bigint }) => void = () => undefined;
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const { executor, repo } = setup(
      () =>
        new Promise((resolve) => {
          markStarted();
          finish = resolve;
        }),
    );

    const pending = executor.execute(HOUSE_A, 'job-1');
    await started;
    executor.interruptRunning();
    finish({ bytes: 400n });

    expect(await pending).toEqual({ status: 'completed', bytes: 400n });
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'completed', bytes: 400n });
  });

  it('does not cancel a job that completed while the cancel was on its way', async () => {
    const { executor, repo } = setup(() => Promise.resolve({ bytes: 400n }));
    let cancel: Promise<unknown> = Promise.resolve();
    const write = repo.transition.bind(repo);
    repo.transition = async (householdId, jobId, from, patch) => {
      const won = await write(householdId, jobId, from, patch);
      // The cancel arrives right after the completion was written, with the attempt still registered.
      if (patch.state === 'completed') cancel = executor.cancelRunning(householdId, jobId);
      return won;
    };

    await executor.execute(HOUSE_A, 'job-1');

    expect(await cancel).toEqual({ status: 'not-running' });
    expect(repo.jobs.get('job-1')?.state).toBe('completed');
  });

  it('does not run a job cancelled between its read and its claim', async () => {
    const download = () => Promise.resolve({ bytes: 1n });
    const { repo, executor, calls } = setup(download);
    // Another writer cancels the job right after this read, before the claim.
    const read = repo.find.bind(repo);
    let raced = false;
    repo.find = async (householdId, jobId) => {
      const found = await read(householdId, jobId);
      if (!raced && found) {
        // Copy before the other writer changes the stored record, so this read keeps its old state.
        const snapshot = { ...found };
        raced = true;
        repo.jobs.get(jobId)!.state = 'cancelled';
        return snapshot;
      }
      return found;
    };

    expect(await executor.execute(HOUSE_A, 'job-1')).toEqual({ status: 'invalid-state', state: 'cancelled' });
    expect(calls).toEqual([]);
    expect(repo.jobs.get('job-1')?.state).toBe('cancelled');
  });
});

describe('DownloadJobExecutor progress', () => {
  it('stores the whole-number progress of a running download', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { executor, repo } = setup(async (request) => {
      request.reportProgress?.(250, 1000);
      await gate;
      return { bytes: 400n };
    });

    const running = executor.execute(HOUSE_A, 'job-1');
    await waitFor(() => repo.jobs.get('job-1')?.progress === 25);
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'running', progress: 25 });

    release();
    await running;
    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'completed', progress: 100 });
  });

  it('keeps progress null while the total size is unknown', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { executor, repo } = setup(async (request) => {
      request.reportProgress?.(250, null);
      await gate;
      return { bytes: 400n };
    });

    const running = executor.execute(HOUSE_A, 'job-1');
    await waitFor(() => repo.jobs.get('job-1')?.state === 'running');
    expect(repo.jobs.get('job-1')?.progress).toBeNull();

    release();
    await running;
  });

  it('never writes progress after the job was cancelled', async () => {
    let report!: (downloaded: number, total: number | null) => void;
    let fail!: (error: Error) => void;
    const { executor, repo } = setup(
      (request) =>
        new Promise((_resolve, reject) => {
          report = (d, t) => request.reportProgress?.(d, t);
          fail = reject;
        }),
    );

    const running = executor.execute(HOUSE_A, 'job-1');
    await waitFor(() => repo.jobs.get('job-1')?.state === 'running');
    await executor.cancelRunning(HOUSE_A, 'job-1');
    report(500, 1000);
    fail(new DownloadFailure('network'));
    await running;

    expect(repo.jobs.get('job-1')).toMatchObject({ state: 'cancelled', progress: null });
  });
});

async function waitFor(condition: () => boolean | undefined): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
