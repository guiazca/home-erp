import { Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { checkDueSuppliers } from '../domain/check-due';
import type { SupplierCheckStore } from '../domain/supplier-check';
import { manifest } from '../manifest';
import type { SupplierRefreshResult } from '../suppliers/refresh-supplier';

const TICK_MS = 60_000;
const READ_EVERY_MS = 6 * 3_600_000;
/** After a failure the store is tried again sooner, but never in a tight loop. */
const RETRY_AFTER_MS = 3_600_000;

/**
 * Reads the free offers of one store in the background, inside the API process (ADR-0011). One instance
 * per store, so a store that fails does not hold back the others. The moment of the last read is stored,
 * so a restart does not read the store again. Nothing runs during maintenance or while the application
 * is switched off. Read-only: no account, no claim (ADR-0059).
 */
export class FreeOfferRefreshScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(FreeOfferRefreshScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly deps: {
      /** Store key, as stored in supplier_checks and in the catalogue. */
      supplier: string;
      prisma: Pick<PrismaService, 'appInstallation'>;
      maintenance: Pick<MaintenanceService, 'current' | 'beginWork'>;
      checks: SupplierCheckStore;
      refresh: () => Promise<SupplierRefreshResult>;
    },
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), TICK_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<void> {
    const { supplier, prisma, maintenance, checks, refresh } = this.deps;
    // The caller checks maintenance and counts the work with no await in between (MaintenanceService).
    if (this.running || maintenance.current()) return;
    this.running = true;
    const done = maintenance.beginWork();
    try {
      const app = await prisma.appInstallation.findUnique({ where: { key: manifest.key }, select: { active: true } });
      if (!app?.active) return;

      const last = await checks.find(supplier);
      const state = {
        supplierKey: supplier,
        lastCheckedAt: last?.lastAttemptAt ?? null,
        minIntervalMs: last?.lastFailure ? RETRY_AFTER_MS : READ_EVERY_MS,
      };
      if (checkDueSuppliers([state], now).length === 0) return;

      // A read that breaks is recorded too: without it the store would be read again every minute.
      const result = await refresh().catch(async (error: unknown) => {
        await checks.record(supplier, now, 'internal');
        throw error;
      });
      if (result.status === 'skipped') return;
      const failure = result.status === 'unavailable' ? result.reason : null;
      await checks.record(supplier, now, failure);
      if (failure) this.logger.warn(JSON.stringify({ msg: 'free_offers_not_read', supplier, reason: failure }));
    } catch (error) {
      this.logger.error(JSON.stringify({ msg: 'free_offers_refresh_failed', error: (error as Error).name }));
    } finally {
      done();
      this.running = false;
    }
  }
}
