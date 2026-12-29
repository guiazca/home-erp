import { Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { DownloadJobExecutor } from './application/job-executor';
import { DownloadFailure } from './application/job-runner';
import { VideoDownloadJobService } from './application/job-service';
import { createYtDlpAdapter } from './infrastructure/ytdlp-adapter';
import { readDownloadWorkerConfig } from './jobs/worker-config';
import { ENABLED_PROVIDERS } from './enabled-providers';
import { DownloadWorkerScheduler } from './jobs/download-worker.scheduler';
import { PrismaDownloadJobRepository } from './infrastructure/prisma-job-repository';
import { VideoDownloadsController } from './video-downloads.controller';

export { ENABLED_PROVIDERS };

@Module({
  controllers: [VideoDownloadsController],
  providers: [
    {
      provide: VideoDownloadJobService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new VideoDownloadJobService({
          repo: new PrismaDownloadJobRepository(prisma),
          enabledProviders: ENABLED_PROVIDERS,
          now: () => new Date(),
          newId,
        }),
    },
    {
      provide: DownloadJobExecutor,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => {
        // Without the worker switched on, no tool is configured and every attempt fails closed.
        const config = readDownloadWorkerConfig(process.env);
        const download = config
          ? createYtDlpAdapter({ binary: config.binary, outputRoot: config.outputRoot, enabledProviders: ENABLED_PROVIDERS })
          : { download: () => Promise.reject(new DownloadFailure('provider-unavailable')) };
        return new DownloadJobExecutor({
          repo: new PrismaDownloadJobRepository(prisma),
          download,
          maxBytesPerJob: config?.maxBytesPerJob ?? 0n,
          storageBudgetBytes: config?.storageBudgetBytes,
          now: () => new Date(),
        });
      },
    },
    DownloadWorkerScheduler,
  ],
  exports: [VideoDownloadJobService],
})
export class VideoDownloadsModule {}
