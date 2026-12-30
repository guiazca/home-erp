import { Module } from '@nestjs/common';
import { MaintenanceService } from '../../platform/maintenance/maintenance.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { ManualClaims } from './claims/manual-claims';
import { FREE_OFFER_STORE, GameDealsController, SUPPLIER_CHECK_STORE } from './game-deals.controller';
import { FreeOfferRefreshScheduler } from './jobs/free-offer-refresh.scheduler';
import { createEpicRefresher } from './suppliers/epic/epic-refresh';
import { createPublicJsonFetcher } from './suppliers/fetch-public-json';
import { createPrismaFreeOfferStore } from './suppliers/free-offer-catalog.prisma-store';
import { createPrismaSupplierCheckStore } from './suppliers/supplier-check.prisma-store';
import { Wishlist } from './wishlist/wishlist';

@Module({
  controllers: [GameDealsController],
  providers: [
    { provide: Wishlist, inject: [PrismaService], useFactory: (prisma: PrismaService) => new Wishlist(prisma) },
    { provide: ManualClaims, inject: [PrismaService], useFactory: (prisma: PrismaService) => new ManualClaims(prisma) },
    { provide: FREE_OFFER_STORE, inject: [PrismaService], useFactory: (prisma: PrismaService) => createPrismaFreeOfferStore(prisma) },
    {
      provide: SUPPLIER_CHECK_STORE,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createPrismaSupplierCheckStore(prisma),
    },
    {
      provide: FreeOfferRefreshScheduler,
      inject: [PrismaService, MaintenanceService],
      useFactory: (prisma: PrismaService, maintenance: MaintenanceService) =>
        new FreeOfferRefreshScheduler({
          prisma,
          maintenance,
          checks: createPrismaSupplierCheckStore(prisma),
          refresh: createEpicRefresher({
            fetchJson: createPublicJsonFetcher(fetch),
            store: createPrismaFreeOfferStore(prisma),
            now: () => new Date(),
          }),
        }),
    },
  ],
})
export class GameDealsModule {}
