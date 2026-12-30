import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { InMemoryDownloadJobRepository } from './in-memory-job-repository';
import { type DownloadFileStore, type StoredDownload, VideoDownloadJobService } from './job-service';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const URL_OK = 'https://www.youtube.com/watch?v=abc123';

function setup(enabled: string[] = ['youtube']) {
  const repo = new InMemoryDownloadJobRepository();
  const stored = new Map<string, StoredDownload>();
  const files: DownloadFileStore = {
    find: (jobId) => Promise.resolve(stored.get(jobId) ?? null),
    jobIds: () => Promise.resolve(new Set(stored.keys())),
    remove: (jobId) => Promise.resolve(void stored.delete(jobId)),
  };
  let counter = 0;
  const service = new VideoDownloadJobService({
    repo,
    files,
    enabledProviders: new Set(enabled as 'youtube'[]),
    now: () => new Date('2026-12-25T10:00:00Z'),
    newId: () => `job-${++counter}`,
  });
  return { repo, service, stored };
}

describe('VideoDownloadJobService.enqueue', () => {
  it('stores a queued job for the household with the validated URL', async () => {
    const { service, repo } = setup();
    const result = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    expect(result).toMatchObject({ status: 'ok', job: { id: 'job-1', householdId: HOUSE_A, state: 'queued', attempt: 0 } });
    expect(repo.jobs.get('job-1')?.sourceUrl).toBe(URL_OK);
  });

  it('rejects a URL when its provider is not enabled, so nothing is stored', async () => {
    const { service, repo } = setup([]);
    const result = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    expect(result).toEqual({ status: 'rejected', reason: 'provider-disabled' });
    expect(repo.jobs.size).toBe(0);
  });

  it.each([
    ['file:///etc/passwd', 'scheme'],
    ['http://127.0.0.1/video', 'private-host'],
    ['https://user:pass@www.youtube.com/watch?v=abc', 'credentials'],
    ['https://www.example.com/video', 'provider-disabled'],
    ['not a url', 'invalid'],
  ])('rejects the unsafe source %s', async (url, reason) => {
    const { service, repo } = setup();
    expect(await service.enqueue(HOUSE_A, url, 'video-720')).toEqual({ status: 'rejected', reason });
    expect(repo.jobs.size).toBe(0);
  });

  it.each(['', '../etc', 'a;rm -rf /', 'x'.repeat(101)])('rejects the format key %j', async (formatId) => {
    const { service, repo } = setup();
    expect(await service.enqueue(HOUSE_A, URL_OK, formatId)).toEqual({ status: 'rejected', reason: 'format' });
    expect(repo.jobs.size).toBe(0);
  });
});

describe('VideoDownloadJobService household isolation', () => {
  it('does not list, read or cancel jobs of another household', async () => {
    const { service } = setup();
    const created = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    const jobId = created.job.id;

    expect(await service.list(HOUSE_B)).toEqual([]);
    expect(await service.get(HOUSE_B, jobId)).toBeNull();
    expect(await service.cancel(HOUSE_B, jobId)).toEqual({ status: 'not-found' });

    // The owner household still sees it untouched.
    expect((await service.get(HOUSE_A, jobId))?.state).toBe('queued');
  });
});

describe('VideoDownloadJobService.cancel', () => {
  it('cancels a queued job', async () => {
    const { service } = setup();
    const created = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    const result = await service.cancel(HOUSE_A, created.job.id);
    expect(result).toMatchObject({ status: 'ok', job: { state: 'cancelled' } });
    expect((await service.get(HOUSE_A, created.job.id))?.state).toBe('cancelled');
  });

  it('never marks a running job cancelled here: that needs the executor to stop the attempt', async () => {
    const { service, repo } = setup();
    const created = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    repo.jobs.get(created.job.id)!.state = 'running';

    expect(await service.cancel(HOUSE_A, created.job.id)).toEqual({ status: 'invalid-state', state: 'running' });
    expect((await service.get(HOUSE_A, created.job.id))?.state).toBe('running');
  });

  it('refuses to cancel a job that is already cancelled', async () => {
    const { service } = setup();
    const created = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    await service.cancel(HOUSE_A, created.job.id);
    expect(await service.cancel(HOUSE_A, created.job.id)).toEqual({ status: 'invalid-state', state: 'cancelled' });
  });
});

describe('VideoDownloadJobService.retry', () => {
  async function failedJob() {
    const setupResult = setup();
    const created = await setupResult.service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    await setupResult.repo.update(HOUSE_A, created.job.id, { state: 'failed', failureReason: 'provider-unavailable', attempt: 2 });
    return { ...setupResult, jobId: created.job.id };
  }

  it('re-queues a failed job and clears its failure reason', async () => {
    const { service, repo, jobId } = await failedJob();
    const result = await service.retry(HOUSE_A, jobId);
    expect(result).toMatchObject({ status: 'ok', job: { state: 'queued', failureReason: null, attempt: 2 } });
    expect(repo.jobs.get(jobId)).toMatchObject({ state: 'queued', failureReason: null });
  });

  it('re-queues a cancelled job', async () => {
    const { service } = setup();
    const created = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    await service.cancel(HOUSE_A, created.job.id);
    expect(await service.retry(HOUSE_A, created.job.id)).toMatchObject({ status: 'ok', job: { state: 'queued' } });
  });

  it.each(['queued', 'running', 'completed'] as const)('refuses to retry a %s job', async (state) => {
    const { service, repo, jobId } = await failedJob();
    await repo.update(HOUSE_A, jobId, { state });
    expect(await service.retry(HOUSE_A, jobId)).toEqual({ status: 'invalid-state', state });
  });

  it('returns not-found for another household and leaves the job untouched', async () => {
    const { service, repo, jobId } = await failedJob();
    expect(await service.retry(HOUSE_B, jobId)).toEqual({ status: 'not-found' });
    expect(repo.jobs.get(jobId)?.state).toBe('failed');
  });

  it('does not cancel a job that started running between its read and the cancel', async () => {
    const { service, repo } = setup();
    const created = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (created.status !== 'ok') throw new Error('setup failed');
    const jobId = created.job.id;
    const read = repo.find.bind(repo);
    let raced = false;
    repo.find = async (householdId, id) => {
      const found = await read(householdId, id);
      if (!raced && found) {
        const snapshot = { ...found };
        raced = true;
        repo.jobs.get(id)!.state = 'running';
        return snapshot;
      }
      return found;
    };

    expect(await service.cancel(HOUSE_A, jobId)).toEqual({ status: 'invalid-state', state: 'running' });
    expect((await service.get(HOUSE_A, jobId))?.state).toBe('running');
  });
});

describe('VideoDownloadJobService.enqueue duplicates', () => {
  it.each(['queued', 'running', 'completed'] as const)(
    'rejects a second request for a %s job of the same URL and format',
    async (state) => {
      const { service, repo } = setup();
      const first = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
      if (first.status !== 'ok') throw new Error('setup failed');
      await repo.update(HOUSE_A, first.job.id, { state });

      const again = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
      expect(again).toEqual({ status: 'rejected', reason: 'duplicate', jobId: first.job.id });
      expect(repo.jobs.size).toBe(1);
    },
  );

  it.each(['failed', 'cancelled'] as const)('allows a new request when the earlier job is %s', async (state) => {
    const { service, repo } = setup();
    const first = await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    if (first.status !== 'ok') throw new Error('setup failed');
    await repo.update(HOUSE_A, first.job.id, { state });

    expect((await service.enqueue(HOUSE_A, URL_OK, 'video-720')).status).toBe('ok');
  });

  it('allows the same URL in another format and the same format for another household', async () => {
    const { service } = setup();
    await service.enqueue(HOUSE_A, URL_OK, 'video-720');
    expect((await service.enqueue(HOUSE_A, URL_OK, 'audio-m4a')).status).toBe('ok');
    expect((await service.enqueue(HOUSE_B, URL_OK, 'video-720')).status).toBe('ok');
  });
});

describe('VideoDownloadJobService finished files', () => {
  const FILE: StoredDownload = { extension: '.mp4', bytes: 5, open: () => Readable.from(['video']) };

  async function completed(title: string | null = 'Férias: dia 1') {
    const context = setup();
    const result = await context.service.enqueue(HOUSE_A, URL_OK, 'best');
    if (result.status !== 'ok') throw new Error('setup failed');
    await context.repo.update(HOUSE_A, result.job.id, { state: 'completed', title });
    context.stored.set(result.job.id, FILE);
    return { ...context, id: result.job.id };
  }

  it('gives the file a safe name made from the title', async () => {
    const { service, id } = await completed();
    expect(await service.file(HOUSE_A, id)).toMatchObject({ status: 'ok', name: 'Férias_ dia 1.mp4' });
  });

  it('names the file when the source gave no title', async () => {
    const { service, id } = await completed(null);
    expect(await service.file(HOUSE_A, id)).toMatchObject({ status: 'ok', name: 'video.mp4' });
  });

  it('never gives nor removes the file of another household', async () => {
    const { service, stored, repo, id } = await completed();
    expect(await service.file(HOUSE_B, id)).toEqual({ status: 'not-found' });
    expect(await service.remove(HOUSE_B, id)).toEqual({ status: 'not-found' });
    expect(stored.has(id)).toBe(true);
    expect(repo.jobs.has(id)).toBe(true);
  });

  it('says there is no file when it is gone from the disk or was never finished', async () => {
    const { service, stored, repo, id } = await completed();
    stored.clear();
    expect(await service.file(HOUSE_A, id)).toEqual({ status: 'no-file' });
    expect(await service.hasFile(repo.jobs.get(id)!)).toBe(false);
  });

  it('removes the job with its file, so the same video can be asked for again', async () => {
    const { service, stored, repo, id } = await completed();
    expect(await service.remove(HOUSE_A, id)).toEqual({ status: 'ok' });
    expect(stored.size).toBe(0);
    expect(repo.jobs.size).toBe(0);
    expect((await service.enqueue(HOUSE_A, URL_OK, 'best')).status).toBe('ok');
  });

  it.each(['queued', 'running'] as const)('refuses to remove a job that is %s', async (state) => {
    const { service, repo, id } = await completed();
    await repo.update(HOUSE_A, id, { state });
    expect(await service.remove(HOUSE_A, id)).toEqual({ status: 'invalid-state', state });
    expect(repo.jobs.size).toBe(1);
  });

  it('keeps a failed job that went back to the queue while it was being removed', async () => {
    const { service, repo, id } = await completed();
    await repo.update(HOUSE_A, id, { state: 'failed' });
    const remove = repo.remove.bind(repo);
    repo.remove = async (...args) => {
      await repo.update(HOUSE_A, id, { state: 'queued' });
      return remove(...args);
    };
    expect(await service.remove(HOUSE_A, id)).toEqual({ status: 'invalid-state', state: 'queued' });
    expect(repo.jobs.size).toBe(1);
  });
});

describe('VideoDownloadJobService concurrent requests', () => {
  it('accepts one of two identical requests made at the same time', async () => {
    const { service, repo } = setup();
    const results = await Promise.all([service.enqueue(HOUSE_A, URL_OK, '137'), service.enqueue(HOUSE_A, URL_OK, '137')]);
    expect(results.map((r) => r.status).sort()).toEqual(['ok', 'rejected']);
    expect(repo.jobs.size).toBe(1);
  });

  it('refuses to retry a job when the same video was requested again meanwhile', async () => {
    const { service, repo } = setup();
    const first = await service.enqueue(HOUSE_A, URL_OK, '137');
    if (first.status !== 'ok') throw new Error('expected a job');
    await repo.update(HOUSE_A, first.job.id, { state: 'failed' });
    await service.enqueue(HOUSE_A, URL_OK, '137');
    await expect(service.retry(HOUSE_A, first.job.id)).resolves.toEqual({ status: 'duplicate' });
  });
});
