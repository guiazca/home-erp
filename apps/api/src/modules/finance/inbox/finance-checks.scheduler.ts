import { Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { formatIso } from '../../../shared/dates';
import { todayIn } from '../../../shared/today';
import type { InboxService } from './inbox.controller';

const TICK_MS = 5 * 60_000;

/**
 * Runs the finance checks once a civil day for each household, so that the alert list is filled without anyone
 * pressing «Verificar agora». Only with finance switched on. The day is remembered in memory: after a restart
 * the checks run again, which is harmless because each check is idempotent. A day is marked done only when every
 * check succeeded, so a check that failed is tried again at the next tick.
 */
export class FinanceChecksScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(FinanceChecksScheduler.name);
  private readonly doneOn = new Map<string, string>();
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly deps: {
      prisma: Pick<PrismaService, 'household' | 'appInstallation'>;
      inbox: Pick<InboxService, 'runScheduledChecks'>;
      maintenance: Pick<MaintenanceService, 'current' | 'beginWork'>;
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
    const { prisma, inbox, maintenance } = this.deps;
    if (this.running) return;
    this.running = true;
    try {
      const app = await prisma.appInstallation.findUnique({ where: { key: 'finance' }, select: { active: true } });
      if (!app?.active) return;
      const households = await prisma.household.findMany({ select: { id: true, timezone: true } });
      for (const household of households) {
        const day = formatIso(todayIn(household.timezone, now));
        if (this.doneOn.get(household.id) === day) continue;
        // The check and the count of work have no await between them (MaintenanceService).
        if (maintenance.current()) return;
        const done = maintenance.beginWork();
        try {
          const result = await inbox.runScheduledChecks(household.id);
          if (result.failed.length === 0) this.doneOn.set(household.id, day);
        } catch (error) {
          this.logger.error(JSON.stringify({ msg: 'finance_checks_failed', error: (error as Error).name }));
        } finally {
          done();
        }
      }
    } catch (error) {
      this.logger.error(JSON.stringify({ msg: 'finance_checks_failed', error: (error as Error).name }));
    } finally {
      this.running = false;
    }
  }
}
