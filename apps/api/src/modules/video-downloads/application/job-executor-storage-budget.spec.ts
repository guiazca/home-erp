import { describe, expect, it } from 'vitest';
import { DownloadJobExecutor } from './job-executor';
import { InMemoryDownloadJobRepository } from './in-memory-job-repository';
import type { DownloadPort, DownloadRequest } from './download-port';
import type { DownloadJobRecord } from './job-service';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const NOW = new Date('2026-12-26T10:00:00Z');
const PER_JOB = 1_000n;

function job(overrides: Partial<DownloadJobRecord>): DownloadJobRecord {
  return {
    // One active job per video and format, so each job here is its own video.
    sourceUrl: `https://www.youtube.com/watch?v=${overrides.id ?? 'job-1'}`,
    id: 'job-1',
    householdId: HOUSE_A,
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

/** Builds an executor with a household storage budget; `calls` records every adapter request. */
function setup(jobs: DownloadJobRecord[], budgetBytes: bigint, bytesProduced = 0n) {
  const repo = new InMemoryDownloadJobRepository();
  for (const record of jobs) repo.jobs.set(record.id, record);
  const calls: DownloadRequest[] = [];
  const port: DownloadPort = {
    download: (request) => {
      calls.push(request);
      return Promise.resolve({ bytes: bytesProduced });
    },
  };
  const executor = new DownloadJobExecutor({
    repo,
    download: port,
    maxBytesPerJob: PER_JOB,
    storageBudgetBytes: budgetBytes,
    now: () => NOW,
  });
  return { repo, executor, calls };
}

describe('DownloadJobExecutor household storage budget', () => {
  it('fails with storage-full without downloading when the household budget is already used', async () => {
    const { executor, repo, calls } = setup([job({ id: 'done', state: 'completed', bytes: 900n }), job({ id: 'next' })], 900n);

    const result = await executor.execute(HOUSE_A, 'next');

    expect(result).toEqual({ status: 'failed', reason: 'storage-full' });
    expect(calls).toHaveLength(0);
    expect(repo.jobs.get('next')).toMatchObject({ state: 'failed', failureReason: 'storage-full' });
  });

  it('caps the adapter limit to the budget left for the household', async () => {
    const { executor, calls } = setup([job({ id: 'done', state: 'completed', bytes: 600n }), job({ id: 'next' })], 1_000n);

    await executor.execute(HOUSE_A, 'next');

    expect(calls).toEqual([expect.objectContaining({ maxBytes: 400n })]);
  });

  it('keeps the per-job limit when the budget left is larger', async () => {
    const { executor, calls } = setup([job({ id: 'next' })], 10_000n);

    await executor.execute(HOUSE_A, 'next');

    expect(calls).toEqual([expect.objectContaining({ maxBytes: PER_JOB })]);
  });

  it('fails with storage-full when the produced file exceeds the budget left', async () => {
    const { executor, repo } = setup([job({ id: 'done', state: 'completed', bytes: 600n }), job({ id: 'next' })], 1_000n, 500n);

    const result = await executor.execute(HOUSE_A, 'next');

    expect(result).toEqual({ status: 'failed', reason: 'storage-full' });
    expect(repo.jobs.get('next')).toMatchObject({ state: 'failed', bytes: 0n });
  });

  it('counts only completed bytes of the same household', async () => {
    const { executor, calls } = setup(
      [
        job({ id: 'other-house', householdId: HOUSE_B, state: 'completed', bytes: 900n }),
        job({ id: 'failed', state: 'failed', bytes: 900n }),
        job({ id: 'next' }),
      ],
      1_000n,
    );

    const result = await executor.execute(HOUSE_A, 'next');

    expect(result).toEqual({ status: 'completed', bytes: 0n });
    expect(calls).toEqual([expect.objectContaining({ maxBytes: PER_JOB })]);
  });
});

describe('DownloadJobExecutor budget shared by running attempts', () => {
  it('leaves a job in the queue while another attempt holds the rest of the budget', async () => {
    const repo = new InMemoryDownloadJobRepository();
    for (const record of [job({ id: 'a' }), job({ id: 'b' })]) repo.jobs.set(record.id, record);
    let finish: () => void = () => undefined;
    const removed: string[] = [];
    const executor = new DownloadJobExecutor({
      repo,
      download: {
        download: () =>
          new Promise((resolve) => {
            finish = () => resolve({ bytes: 100n });
          }),
      },
      files: { remove: (id) => Promise.resolve(void removed.push(id)) },
      maxBytesPerJob: PER_JOB,
      storageBudgetBytes: PER_JOB,
      now: () => NOW,
    });

    const first = executor.execute(HOUSE_A, 'a');
    await new Promise((resolve) => setImmediate(resolve));
    await expect(executor.execute(HOUSE_A, 'b')).resolves.toEqual({ status: 'requeued' });
    expect(repo.jobs.get('b')).toMatchObject({ state: 'queued', attempt: 0 });

    // A cancel that arrives as the download ends deletes the finished file.
    await executor.cancelRunning(HOUSE_A, 'a');
    finish();
    await expect(first).resolves.toEqual({ status: 'cancelled' });
    expect(removed).toEqual(['a']);
  });
});
