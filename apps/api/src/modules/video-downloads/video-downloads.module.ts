import { Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { VideoDownloadJobService } from './application/job-service';
import { PrismaDownloadJobRepository } from './infrastructure/prisma-job-repository';
import { VideoDownloadsController } from './video-downloads.controller';

@Module({
  controllers: [VideoDownloadsController],
  providers: [
    {
      provide: VideoDownloadJobService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new VideoDownloadJobService({
          repo: new PrismaDownloadJobRepository(prisma),
          // No provider is enabled by default: each source needs its legal and terms review first.
          enabledProviders: new Set(),
          now: () => new Date(),
          newId,
        }),
    },
  ],
  exports: [VideoDownloadJobService],
})
export class VideoDownloadsModule {}
