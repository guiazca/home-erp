import { Logger, Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { DownloadJobExecutor } from './application/job-executor';
import { DownloadFailure } from './application/download-port';
import { VideoDownloadJobService } from './application/job-service';
import { createYtDlpAdapter } from './infrastructure/ytdlp-adapter';
import { createDownloadFileStore } from './infrastructure/download-files';
import { readDownloadWorkerConfig } from './jobs/worker-config';
import { ENABLED_PROVIDERS } from './enabled-providers';
import { DownloadWorkerScheduler } from './jobs/download-worker.scheduler';
import { PrismaDownloadJobRepository } from './infrastructure/prisma-job-repository';
import { DOWNLOADS_ENABLED, VideoDownloadsController } from './video-downloads.controller';

export { ENABLED_PROVIDERS };

const logger = new Logger('VideoDownloads');

@Module({
  controllers: [VideoDownloadsController],
  providers: [
    {
      provide: VideoDownloadJobService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new VideoDownloadJobService({
          repo: new PrismaDownloadJobRepository(prisma),
          files: createDownloadFileStore(readDownloadWorkerConfig(process.env)?.outputRoot),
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
          ? createYtDlpAdapter({
              binary: config.binary,
              outputRoot: config.outputRoot,
              enabledProviders: ENABLED_PROVIDERS,
              onFailure: (detail) => logger.warn(JSON.stringify({ msg: 'video_download_tool_failed', detail })),
            })
          : { download: () => Promise.reject(new DownloadFailure('provider-unavailable')) };
        return new DownloadJobExecutor({
          repo: new PrismaDownloadJobRepository(prisma),
          download,
          maxBytesPerJob: config?.maxBytesPerJob ?? 0n,
          storageBudgetBytes: config?.storageBudgetBytes,
          files: createDownloadFileStore(config?.outputRoot),
          now: () => new Date(),
        });
      },
    },
    { provide: DOWNLOADS_ENABLED, useFactory: () => readDownloadWorkerConfig(process.env) !== null },
    DownloadWorkerScheduler,
  ],
  exports: [VideoDownloadJobService],
})
export class VideoDownloadsModule {}
