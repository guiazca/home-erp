import { Module } from '@nestjs/common';
import { MaintenanceService } from '../../platform/maintenance/maintenance.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { ManualClaims } from './claims/manual-claims';
import { FREE_OFFER_STORE, GameDealsController, SUPPLIER_CHECK_STORE } from './game-deals.controller';
import { FreeOfferRefreshScheduler } from './jobs/free-offer-refresh.scheduler';
import { EPIC_SUPPLIER, createEpicRefresher } from './suppliers/epic/epic-refresh';
import { createPublicJsonFetcher } from './suppliers/fetch-public-json';
import { createPrismaFreeOfferStore } from './suppliers/free-offer-catalog.prisma-store';
import { createSteamRefresher, STEAM_SUPPLIER } from './suppliers/steam/steam-refresh';
import { createPrismaSupplierCheckStore } from './suppliers/supplier-check.prisma-store';
import { Wishlist } from './wishlist/wishlist';
import { AlertSources } from '../../platform/alerts/alert-sources';
import { AlertsModule } from '../../platform/alerts/alerts.module';
import { GameAlertSource } from './alerts/game-alert-source';

/** One scheduler per store, so one store that fails does not hold back the others. */
export const STEAM_REFRESH_SCHEDULER = Symbol('STEAM_REFRESH_SCHEDULER');

@Module({
  imports: [AlertsModule],
  controllers: [GameDealsController],
  providers: [
    {
      provide: GameAlertSource,
      inject: [PrismaService, ManualClaims, AlertSources],
      useFactory: (prisma: PrismaService, claims: ManualClaims, sources: AlertSources) => {
        const source = new GameAlertSource(prisma, claims);
        sources.register(source);
        return source;
      },
    },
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
          supplier: EPIC_SUPPLIER,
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
    {
      provide: STEAM_REFRESH_SCHEDULER,
      inject: [PrismaService, MaintenanceService],
      useFactory: (prisma: PrismaService, maintenance: MaintenanceService) =>
        new FreeOfferRefreshScheduler({
          supplier: STEAM_SUPPLIER,
          prisma,
          maintenance,
          checks: createPrismaSupplierCheckStore(prisma),
          refresh: createSteamRefresher({
            fetchJson: createPublicJsonFetcher(fetch),
            store: createPrismaFreeOfferStore(prisma),
            now: () => new Date(),
          }),
        }),
    },
  ],
})
export class GameDealsModule {}
