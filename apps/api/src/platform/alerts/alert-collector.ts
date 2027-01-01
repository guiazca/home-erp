import { Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { todayIn } from '../../shared/today';
import type { MaintenanceService } from '../maintenance/maintenance.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AlertSources } from './alert-sources';
import type { AlertsService } from './alerts.service';

const TICK_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
/** Closed alerts are kept this long, so that a recent one can still be seen. */
const KEEP_CLOSED_MS = 90 * DAY_MS;

/**
 * Asks every application with an active source what is true now, for every household, every 5 minutes.
 * Nothing runs at start-up (the integration tests start the whole application). Nothing runs during
 * maintenance, and a source that fails closes nothing. An application that is switched off is not asked,
 * and its alerts are not closed: the list hides them.
 */
export class AlertCollector implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AlertCollector.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: Pick<PrismaService, 'household' | 'appInstallation'>,
    private readonly sources: Pick<AlertSources, 'all'>,
    private readonly alerts: Pick<AlertsService, 'reconcile' | 'purgeClosedBefore'>,
    private readonly maintenance: Pick<MaintenanceService, 'current' | 'beginWork'>,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), TICK_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const households = await this.prisma.household.findMany({ select: { id: true, timezone: true } });
      for (const household of households) {
        // The check and the count of work have no await between them (MaintenanceService).
        if (this.maintenance.current()) return;
        const done = this.maintenance.beginWork();
        try {
          await this.collectHousehold(household.id, household.timezone, now);
        } finally {
          done();
        }
      }
      await this.alerts.purgeClosedBefore(new Date(now.getTime() - KEEP_CLOSED_MS));
    } catch (error) {
      this.logger.error(JSON.stringify({ msg: 'alerts_collection_failed', error: (error as Error).name }));
    } finally {
      this.running = false;
    }
  }

  private async collectHousehold(householdId: string, timezone: string, now: Date): Promise<void> {
    const today = todayIn(timezone, now);
    const active = new Set(
      (await this.prisma.appInstallation.findMany({ where: { active: true }, select: { key: true } })).map((r) => r.key),
    );
    for (const source of this.sources.all()) {
      if (!active.has(source.app)) continue;
      try {
        const drafts = await source.collect({ householdId, today, now });
        await this.alerts.reconcile(source.app, householdId, drafts, now);
      } catch (error) {
        // Only the name of the error is logged: its message may carry private data.
        this.logger.warn(JSON.stringify({ msg: 'alert_source_failed', app: source.app, error: (error as Error).name }));
      }
    }
  }
}
