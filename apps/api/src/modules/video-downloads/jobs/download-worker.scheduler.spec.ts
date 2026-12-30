import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { DownloadWorkerScheduler } from './download-worker.scheduler';
import { DownloadJobExecutor } from '../application/job-executor';

const KEYS = ['VIDEO_DOWNLOADS_WORKER', 'VIDEO_DOWNLOADS_YTDLP', 'VIDEO_DOWNLOADS_DIR', 'VIDEO_DOWNLOADS_CONCURRENCY'] as const;

function fakePrisma() {
  const findMany = vi.fn().mockResolvedValue([]);
  const updateMany = vi.fn().mockResolvedValue({ count: 0 });
  return { prisma: { downloadJob: { findMany, updateMany } } as unknown as PrismaService, findMany, updateMany };
}

function fakeExecutor() {
  return new DownloadJobExecutor({
    repo: {
      find: () => Promise.resolve(null),
      insert: () => Promise.resolve(),
      update: () => Promise.resolve(),
      transition: () => Promise.resolve(false),
      remove: () => Promise.resolve(true),
      list: () => Promise.resolve([]),
    },
    download: { download: () => Promise.reject(new Error('not expected')) },
    maxBytesPerJob: 1n,
    now: () => new Date(),
  });
}

function fakeMaintenance(paused = false) {
  const beginWork = vi.fn(() => () => undefined);
  const service = { current: () => (paused ? { reason: 'backup' } : null), beginWork } as unknown as MaintenanceService;
  return { service, beginWork };
}

describe('DownloadWorkerScheduler', () => {
  let root: string;
  const saved = new Map<string, string | undefined>();

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vd-scheduler-'));
    for (const key of KEYS) saved.set(key, process.env[key]);
  });

  afterEach(async () => {
    for (const key of KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  it('does nothing at boot while the worker is off', () => {
    delete process.env.VIDEO_DOWNLOADS_WORKER;
    const { prisma, findMany } = fakePrisma();
    const scheduler = new DownloadWorkerScheduler(prisma, fakeMaintenance().service, fakeExecutor());

    scheduler.onApplicationBootstrap();
    scheduler.onApplicationShutdown();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('fails the boot when the worker is on without a valid configuration', () => {
    process.env.VIDEO_DOWNLOADS_WORKER = 'on';
    process.env.VIDEO_DOWNLOADS_YTDLP = 'yt-dlp';
    process.env.VIDEO_DOWNLOADS_DIR = 'relative/dir';
    const scheduler = new DownloadWorkerScheduler(fakePrisma().prisma, fakeMaintenance().service, fakeExecutor());
    expect(() => scheduler.onApplicationBootstrap()).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
  });

  it('empties the temporary area, looks for queued jobs and stops on shutdown', async () => {
    process.env.VIDEO_DOWNLOADS_WORKER = 'on';
    process.env.VIDEO_DOWNLOADS_YTDLP = 'yt-dlp';
    process.env.VIDEO_DOWNLOADS_DIR = root;
    process.env.VIDEO_DOWNLOADS_CONCURRENCY = '1';

    // A leftover from a crashed attempt, and a finished download that must survive.
    await mkdir(join(root, 'tmp', 'ytdlp-old'), { recursive: true });
    await mkdir(join(root, 'done', 'ytdlp-kept'), { recursive: true });
    const old = join(root, 'tmp', 'ytdlp-old', 'download.part');
    const finished = join(root, 'done', 'ytdlp-kept', 'download.mp4');
    const longAgo = new Date(Date.now() - 48 * 3_600_000);
    for (const file of [old, finished]) {
      await writeFile(file, 'x');
      await utimes(file, longAgo, longAgo);
    }

    const { prisma, findMany, updateMany } = fakePrisma();
    const { service, beginWork } = fakeMaintenance();
    const scheduler = new DownloadWorkerScheduler(prisma, service, fakeExecutor());

    scheduler.onApplicationBootstrap();
    // Let the first pass finish: it sweeps, then asks the database for queued jobs.
    await vi.waitFor(() => expect(findMany).toHaveBeenCalled());
    await vi.waitFor(() => expect(beginWork).toHaveBeenCalled());
    scheduler.onApplicationShutdown();

    await expect(stat(old)).rejects.toThrow();
    // A finished download is never treated as a temporary file.
    await expect(stat(finished)).resolves.toBeDefined();
    // Jobs a stopped process left running go back to the queue, up to three attempts.
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { state: 'RUNNING', attempt: { lt: 3 } },
        data: expect.objectContaining({ state: 'QUEUED' }) as unknown,
      }),
    );
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { state: 'QUEUED' }, take: 1 }));
  });

  it('keeps a download counted as work until it finishes, so a restore waits for it', async () => {
    process.env.VIDEO_DOWNLOADS_WORKER = 'on';
    process.env.VIDEO_DOWNLOADS_YTDLP = 'yt-dlp';
    process.env.VIDEO_DOWNLOADS_DIR = root;
    const { prisma, findMany } = fakePrisma();
    findMany.mockResolvedValue([{ id: 'job-1', householdId: 'house-a' }]);
    let finish: () => void = () => undefined;
    const executor = fakeExecutor();
    const execute = vi.spyOn(executor, 'execute').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ status: 'cancelled' });
        }),
    );
    let inFlight = 0;
    const maintenance = {
      current: () => null,
      beginWork: () => {
        inFlight += 1;
        return () => {
          inFlight -= 1;
        };
      },
    } as unknown as MaintenanceService;
    const scheduler = new DownloadWorkerScheduler(prisma, maintenance, executor);

    scheduler.onApplicationBootstrap();
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    scheduler.onApplicationShutdown();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(inFlight).toBe(1);
    finish();
    await vi.waitFor(() => expect(inFlight).toBe(0));
  });

  it('starts no pass while the application is in maintenance', async () => {
    process.env.VIDEO_DOWNLOADS_WORKER = 'on';
    process.env.VIDEO_DOWNLOADS_YTDLP = 'yt-dlp';
    process.env.VIDEO_DOWNLOADS_DIR = root;
    const { prisma, findMany } = fakePrisma();
    const scheduler = new DownloadWorkerScheduler(prisma, fakeMaintenance(true).service, fakeExecutor());

    scheduler.onApplicationBootstrap();
    scheduler.onApplicationShutdown();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(findMany).not.toHaveBeenCalled();
  });
});
