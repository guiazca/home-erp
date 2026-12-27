import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { InMemoryDownloadJobRepository } from './application/in-memory-job-repository';
import { VideoDownloadJobService } from './application/job-service';
import { VideoDownloadsController } from './video-downloads.controller';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const JOB_ID = '0190b0a0-0000-7000-8000-0000000000f1';
const URL_OK = 'https://youtu.be/abc123';

function setup(enabled: 'youtube'[] = ['youtube']) {
  const repo = new InMemoryDownloadJobRepository();
  const service = new VideoDownloadJobService({
    repo,
    enabledProviders: new Set(enabled),
    now: () => new Date('2026-12-25T10:00:00Z'),
    newId: () => JOB_ID,
  });
  return { repo, controller: new VideoDownloadsController(service) };
}

describe('VideoDownloadsController', () => {
  it('creates a job and never exposes the household id or stored paths', async () => {
    const { controller } = setup();
    const { job } = await controller.enqueue(HOUSE_A, { sourceUrl: URL_OK, formatId: 'video-720' });
    expect(job).toEqual({
      id: JOB_ID,
      sourceUrl: URL_OK,
      formatId: 'video-720',
      state: 'queued',
      attempt: 0,
      bytes: '0',
      failureReason: null,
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
});
