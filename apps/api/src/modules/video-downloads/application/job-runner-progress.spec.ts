import { describe, expect, it } from 'vitest';
import { type DownloadPort, type DownloadRequest, JobRunner } from './job-runner';

const POLICY = { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 10_000 };

function runner(download: DownloadPort) {
  return new JobRunner({
    download,
    maxConcurrency: 1,
    retryPolicy: POLICY,
    storageLimitBytes: 1_000n,
    now: () => 0,
  });
}

/** A port that reports progress through the request callback and then waits for the test to settle it. */
function reportingPort() {
  let request: DownloadRequest | undefined;
  let settle: (v: { bytes: bigint }) => void = () => {};
  const port: DownloadPort = {
    download: (req) => {
      request = req;
      return new Promise((resolve) => {
        settle = resolve;
      });
    },
  };
  return {
    port,
    report: (downloaded: number, total: number | null) => request?.reportProgress?.(downloaded, total),
    finish: (bytes: bigint) => settle({ bytes }),
  };
}

describe('JobRunner progress', () => {
  it('starts without progress and exposes the percentage reported while running', async () => {
    const { port, report, finish } = reportingPort();
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });
    expect(jobs.get('a')?.progress).toBeNull();

    const started = jobs.tick();
    report(250, 1000);
    expect(jobs.get('a')?.progress).toBe(25);

    report(1000, 1000);
    expect(jobs.get('a')?.progress).toBe(100);

    finish(10n);
    await started;
    expect(jobs.get('a')).toMatchObject({ state: 'completed', progress: 100 });
  });

  it('keeps progress null when the total size is unknown', async () => {
    const { port, report, finish } = reportingPort();
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    const started = jobs.tick();
    report(500, null);
    expect(jobs.get('a')?.progress).toBeNull();

    finish(1n);
    await started;
  });

  it('ignores progress reported after the job was cancelled', () => {
    const { port, report } = reportingPort();
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    void jobs.tick();
    expect(jobs.cancel('a')).toBe(true);
    report(500, 1000);

    expect(jobs.get('a')).toMatchObject({ state: 'cancelled', progress: null });
  });

  it('clears progress when a failed job is queued again', async () => {
    const port: DownloadPort = {
      download: (req) => {
        req.reportProgress?.(900, 1000);
        return Promise.reject(new Error('boom'));
      },
    };
    const jobs = runner(port);
    jobs.enqueue({ id: 'a', sourceUrl: 'https://a', formatId: 'mp4' });

    await jobs.tick();
    expect(jobs.get('a')).toMatchObject({ state: 'queued', failure: 'provider-unavailable', progress: null });
  });
});
