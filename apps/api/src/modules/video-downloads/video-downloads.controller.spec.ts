import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { InMemoryDownloadJobRepository } from './application/in-memory-job-repository';
import { DownloadJobExecutor } from './application/job-executor';
import { DownloadFailure, type DownloadPort } from './application/download-port';
import { type StoredDownload, VideoDownloadJobService } from './application/job-service';
import { VideoDownloadsController } from './video-downloads.controller';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const JOB_ID = '0190b0a0-0000-7000-8000-0000000000f1';
const URL_OK = 'https://youtu.be/abc123';

/** Transfer that runs until its signal aborts, like a download in progress. */
const hangingPort: DownloadPort = {
  download: ({ signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DownloadFailure('cancelled')));
    }),
};

function setup(enabled: 'youtube'[] = ['youtube'], file: StoredDownload | null = null) {
  const repo = new InMemoryDownloadJobRepository();
  const service = new VideoDownloadJobService({
    repo,
    files: {
      find: () => Promise.resolve(file),
      jobIds: () => Promise.resolve(new Set(file ? [JOB_ID] : [])),
      remove: () => Promise.resolve(),
    },
    enabledProviders: new Set(enabled),
    now: () => new Date('2026-12-25T10:00:00Z'),
    newId: () => JOB_ID,
  });
  const executor = new DownloadJobExecutor({
    repo,
    download: hangingPort,
    maxBytesPerJob: 1_000n,
    now: () => new Date('2026-12-25T10:00:00Z'),
  });
  return { repo, executor, controller: new VideoDownloadsController(service, executor, true) };
}

describe('VideoDownloadsController', () => {
  it('creates a job and never exposes the household id or stored paths', async () => {
    const { controller } = setup();
    const { job } = await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    expect(job).toEqual({
      id: JOB_ID,
      sourceUrl: 'https://www.youtube.com/watch?v=abc123',
      formatId: 'video-720',
      title: null,
      state: 'queued',
      attempt: 0,
      bytes: '0',
      progress: null,
      failureReason: null,
      hasFile: false,
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:00.000Z',
    });
    expect(JSON.stringify(job)).not.toContain(HOUSE_A);
  });

  it('answers a rejected URL with a message code and the reason', async () => {
    const { controller } = setup([]);
    await expect(controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' })).rejects.toMatchObject({
      response: { messageCode: 'VIDEO_DOWNLOADS_URL_REJECTED', reason: 'provider-disabled' },
    });
    await expect(controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('answers a repeated URL and format with a conflict that names the existing job', async () => {
    const { controller } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    await expect(controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' })).rejects.toMatchObject({
      response: { messageCode: 'VIDEO_DOWNLOADS_JOB_DUPLICATE', jobId: JOB_ID },
    });
    await expect(controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns not found for a job of another household, on read and on cancel', async () => {
    const { controller } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });

    await expect(controller.get(HOUSE_B, JOB_ID)).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.cancel(HOUSE_B, JOB_ID)).rejects.toBeInstanceOf(NotFoundException);
    const { jobs } = await controller.list(HOUSE_B);
    expect(jobs).toEqual([]);
  });

  it('cancels a queued job and maps an invalid cancel to a bad request', async () => {
    const { controller } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });

    const { job } = await controller.cancel(HOUSE_A, JOB_ID);
    expect(job.state).toBe('cancelled');
    await expect(controller.cancel(HOUSE_A, JOB_ID)).rejects.toMatchObject({
      response: { messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: 'cancelled' },
    });
  });
});

describe('VideoDownloadsController retry', () => {
  it('re-queues a cancelled job and refuses a retry of a queued one', async () => {
    const { controller } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    await controller.cancel(HOUSE_A, JOB_ID);

    const { job } = await controller.retry(HOUSE_A, JOB_ID);
    expect(job.state).toBe('queued');
    await expect(controller.retry(HOUSE_A, JOB_ID)).rejects.toMatchObject({
      response: { messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: 'queued' },
    });
  });

  it('returns not found for a job of another household', async () => {
    const { controller } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    await controller.cancel(HOUSE_A, JOB_ID);
    await expect(controller.retry(HOUSE_B, JOB_ID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('stops a job that is running in this process and returns it cancelled', async () => {
    const { controller, executor, repo } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    const attempt = executor.execute(HOUSE_A, JOB_ID);
    await vi.waitFor(() => expect(repo.jobs.get(JOB_ID)?.state).toBe('running'));

    const { job } = await controller.cancel(HOUSE_A, JOB_ID);
    expect(job.state).toBe('cancelled');
    await expect(attempt).resolves.toEqual({ status: 'cancelled' });
  });

  it('refuses to cancel a running job that this process is not running', async () => {
    const { controller, repo } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    repo.jobs.get(JOB_ID)!.state = 'running';

    await expect(controller.cancel(HOUSE_A, JOB_ID)).rejects.toMatchObject({
      response: { messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: 'running' },
    });
  });

  it('does not stop a running job of another household', async () => {
    const { controller, executor, repo } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    const attempt = executor.execute(HOUSE_A, JOB_ID);
    await vi.waitFor(() => expect(repo.jobs.get(JOB_ID)?.state).toBe('running'));

    await expect(controller.cancel(HOUSE_B, JOB_ID)).rejects.toBeInstanceOf(NotFoundException);
    // The owner's attempt keeps running until it is cancelled by its own household.
    await controller.cancel(HOUSE_A, JOB_ID);
    await expect(attempt).resolves.toEqual({ status: 'cancelled' });
  });

  it('sends a finished file as an attachment with its name, never inline', async () => {
    const { controller, repo } = setup(['youtube'], { extension: '.mp4', bytes: 5, open: () => Readable.from(['video']) });
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'best' });
    await repo.update(HOUSE_A, JOB_ID, { state: 'completed', title: 'Praia "a" 100% \ud83c' });
    const set = vi.fn();

    const file = await controller.file(HOUSE_A, JOB_ID, { set } as unknown as Response);

    expect(file.getHeaders()).toEqual({
      type: 'application/octet-stream',
      length: 5,
      disposition: `attachment; filename="Praia _a_ 100_ _.mp4"; filename*=UTF-8''Praia%20_a_%20100%25%20%EF%BF%BD.mp4`,
    });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' }));
    expect((await controller.list(HOUSE_A)).jobs[0]).toMatchObject({ hasFile: true });
    await expect(controller.file(HOUSE_B, JOB_ID, { set } as unknown as Response)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('says so when the finished file is gone, and still lets the job be removed', async () => {
    const { controller, repo } = setup();
    await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'best' });
    await expect(controller.remove(HOUSE_A, JOB_ID)).rejects.toBeInstanceOf(BadRequestException);
    await repo.update(HOUSE_A, JOB_ID, { state: 'completed' });

    await expect(controller.file(HOUSE_A, JOB_ID, {} as Response)).rejects.toMatchObject({
      response: { messageCode: 'VIDEO_DOWNLOADS_FILE_MISSING' },
    });
    await expect(controller.remove(HOUSE_B, JOB_ID)).rejects.toBeInstanceOf(NotFoundException);
    await controller.remove(HOUSE_A, JOB_ID);
    expect(await controller.list(HOUSE_A)).toEqual({ jobs: [], enabled: true });
  });
});
