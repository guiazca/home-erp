import { Module } from '@nestjs/common';
import type { SourceProvider } from './domain/source-url';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { VideoDownloadJobService } from './application/job-service';
import { PrismaDownloadJobRepository } from './infrastructure/prisma-job-repository';
import { VideoDownloadsController } from './video-downloads.controller';

/** Sources the owner approved for this instance. Each one is still subject to the terms of its platform. */
export const ENABLED_PROVIDERS: ReadonlySet<SourceProvider> = new Set<SourceProvider>(['youtube', 'instagram']);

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
  ],
  exports: [VideoDownloadJobService],
})
export class VideoDownloadsModule {}
