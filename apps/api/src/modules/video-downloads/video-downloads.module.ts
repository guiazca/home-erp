import { Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { VideoDownloadJobService } from './application/job-service';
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
    DownloadWorkerScheduler,
  ],
  exports: [VideoDownloadJobService],
})
export class VideoDownloadsModule {}
