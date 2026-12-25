import { Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { OrphanCollectionScheduler } from './orphan-collection-scheduler';
import { OrphanCollector } from './orphan-collector';
import { STORAGE_PORT, type StoragePort } from './storage.port';
import { StorageModule } from './storage.module';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
/** Blobs younger than this are never collected: an import may still be committing them. */
const GRACE_MS = ONE_DAY_MS;

@Module({
  imports: [StorageModule],
  providers: [
    {
      provide: OrphanCollectionScheduler,
      inject: [PrismaService, STORAGE_PORT, MaintenanceService],
      useFactory: (prisma: PrismaService, storage: StoragePort, maintenance: MaintenanceService) => {
        const collector = new OrphanCollector(prisma, storage, () => new Date(), GRACE_MS, maintenance);
        const scheduler = new OrphanCollectionScheduler(collector);
        scheduler.start(ONE_DAY_MS);
        return scheduler;
      },
    },
  ],
})
export class OrphanCollectionModule implements OnModuleDestroy {
  constructor(@Inject(OrphanCollectionScheduler) private readonly scheduler: OrphanCollectionScheduler) {}

  async onModuleDestroy(): Promise<void> {
    await this.scheduler.stopAndWait();
  }
}
