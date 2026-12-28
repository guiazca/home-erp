import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { join } from 'node:path';
import { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { sweepTempFiles } from '../infrastructure/temp-file-sweeper';
import { TEMP_SUBDIR } from '../infrastructure/ytdlp-adapter';
import { PrismaDownloadJobRepository } from '../infrastructure/prisma-job-repository';
import { DownloadJobExecutor } from '../application/job-executor';
import { DownloadWorker, DownloadWorkerLoop } from './download-worker';
import { readDownloadWorkerConfig } from './worker-config';

/** Temporary files older than this are removed at boot. Nothing runs yet at that point. */
const TEMP_MAX_AGE_MS = 24 * 3_600_000;

/**
 * Starts the download worker inside the API process when VIDEO_DOWNLOADS_WORKER is "on".
 * Off by default: without that switch nothing is scheduled and no tool is run.
 */
@Injectable()
export class DownloadWorkerScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DownloadWorkerScheduler.name);
  private loop?: DownloadWorkerLoop;

  constructor(
    private readonly prisma: PrismaService,
    private readonly maintenance: MaintenanceService,
    private readonly executor: DownloadJobExecutor,
  ) {}

  onApplicationBootstrap(): void {
    const config = readDownloadWorkerConfig(process.env);
    if (!config) return;

    const repo = new PrismaDownloadJobRepository(this.prisma);
    const worker = new DownloadWorker({
      nextQueued: (limit) => repo.findQueued(limit),
      // Each download counts as work until it ends: a restore never starts while one can still write.
      execute: async (householdId, jobId) => {
        const done = this.maintenance.beginWork();
        try {
          await this.executor.execute(householdId, jobId);
        } finally {
          done();
        }
      },
      concurrency: config.concurrency,
      onError: (reason) => this.logger.warn(JSON.stringify({ msg: 'video_download_failed', reason })),
    });
    this.loop = new DownloadWorkerLoop({
      worker,
      // Runs before the first pass, when this process has no download yet.
      sweep: async () => {
        await repo.failInterrupted(new Date());
        await sweepTempFiles({
          tempRoot: join(config.outputRoot, TEMP_SUBDIR),
          now: Date.now(),
          maxAgeMs: TEMP_MAX_AGE_MS,
          activePaths: [],
        });
      },
      paused: () => Boolean(this.maintenance.current()),
      interrupt: () => this.executor.interruptRunning(),
      beginWork: () => this.maintenance.beginWork(),
      intervalMs: config.intervalMs,
      onError: (reason) => this.logger.warn(JSON.stringify({ msg: 'video_download_pass_failed', reason })),
    });
    this.loop.start();
    this.logger.log(JSON.stringify({ msg: 'video_download_worker_started', concurrency: config.concurrency }));
  }

  onApplicationShutdown(): void {
    this.loop?.stop();
  }
}
