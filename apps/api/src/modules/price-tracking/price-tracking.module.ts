import { Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { PriceTrackingService } from './application/price-tracking.service';
import { PriceTrackingController } from './price-tracking.controller';
import { PrismaPriceTrackingRepository } from './infrastructure/prisma-price-tracking.repository';
import { PostgresJobQueue } from '../../platform/jobs/postgres-job-queue';
import { resolveHost } from './infrastructure/dns-resolver';
import { fetchTransport } from './extraction';
import { StoreThrottle } from './jobs/store-throttle';
import { PriceCheckScheduler } from './jobs/price-check-scheduler';

@Module({
  controllers: [PriceTrackingController],
  providers: [
    PriceCheckScheduler,
    {
      provide: PriceTrackingService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new PriceTrackingService({
          repo: new PrismaPriceTrackingRepository(prisma),
          fetch: { transport: fetchTransport, resolve: resolveHost },
          throttle: new StoreThrottle(),
          now: () => new Date(),
          newId,
          queue: new PostgresJobQueue(prisma),
        }),
    },
  ],
  exports: [PriceTrackingService],
})
export class PriceTrackingModule {}
