import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { PostgresJobQueue } from '../../../platform/jobs/postgres-job-queue';
import { PriceTrackingService, FETCH_ITEM_JOB } from '../application/price-tracking.service';
import { runFetchItemJob } from './fetch-item';
import { drainQueue } from '../../../platform/jobs/drain-queue';
import { runPriceChecks } from './price-check-run';

/** The queue is drained every minute, so a deferred read gets its turn; due reads are queued hourly. */
const DRAIN_EVERY_MS = 60_000;
const ENQUEUE_EVERY_MS = 3_600_000;
const MIN_INTERVAL_MS = 6 * 3_600_000;
const QUEUE_LIMIT_PER_HOUSEHOLD = 50;
const DRAIN_BATCH = 10;
/** Finished jobs are kept a week for diagnosis, then forgotten. */
const KEEP_DONE_MS = 7 * 24 * 3_600_000;

/**
 * Runs the periodic price checks inside the API process, at start and every minute. Once an
 * hour a pass queues the due reads per household; every pass drains a bounded batch of the queue.
 * Reads go to public product pages only (ADR-0053); a failing store never blocks the rest.
 * One pass at a time: a slow pass is not overlapped by the next timer tick.
 */
@Injectable()
export class PriceCheckScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PriceCheckScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastEnqueueAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly prisma: PrismaService,
    private readonly service: PriceTrackingService,
    private readonly maintenance: MaintenanceService,
  ) {}

  onApplicationBootstrap(): void {
    void this.run();
    this.timer = setInterval(() => void this.run(), DRAIN_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<void> {
    // The caller checks maintenance and counts the work with no await in between (MaintenanceService).
    if (this.running || this.maintenance.current()) return;
    this.running = true;
    const done = this.maintenance.beginWork();
    try {
      const queue = new PostgresJobQueue(this.prisma);
      const enqueue = Date.now() - this.lastEnqueueAt >= ENQUEUE_EVERY_MS;
      if (enqueue) {
        this.lastEnqueueAt = Date.now();
        await queue.purgeDone(new Date(Date.now() - KEEP_DONE_MS), [FETCH_ITEM_JOB]);
      }
      const result = await runPriceChecks({
        householdIds: async () => {
          if (!enqueue) return [];
          const rows = await this.prisma.priceTrackingItem.findMany({ distinct: ['householdId'], select: { householdId: true } });
          return rows.map((r) => r.householdId);
        },
        enqueueDue: (householdId) => this.service.enqueueDueChecks(householdId, MIN_INTERVAL_MS, QUEUE_LIMIT_PER_HOUSEHOLD),
        drain: () =>
          drainQueue(
            queue,
            {
              [FETCH_ITEM_JOB]: (job) => runFetchItemJob(job, (hh, id) => this.service.refreshItem(hh, id)),
            },
            () => new Date(),
            DRAIN_BATCH,
          ),
        paused: () => Boolean(this.maintenance.current()),
      });
      if (result.householdErrors > 0 || result.drained.failed > 0) {
        this.logger.warn(
          JSON.stringify({ msg: 'price_checks_partial', householdErrors: result.householdErrors, failed: result.drained.failed }),
        );
      }
    } catch (error) {
      this.logger.error(JSON.stringify({ msg: 'price_checks_failed', error: (error as Error).name }));
    } finally {
      done();
      this.running = false;
    }
  }
}
