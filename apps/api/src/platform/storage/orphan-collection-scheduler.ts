import { Logger } from '@nestjs/common';
import type { CollectionReport, OrphanCollector } from './orphan-collector';

/**
 * Runs the orphan collector on a timer (#132, option A). A run that overlaps
 * the previous one is skipped, and a failed run is logged, never thrown into
 * the timer. The timer is unref'd so it never keeps the process alive.
 */
export class OrphanCollectionScheduler {
  private readonly logger = new Logger('OrphanCollectionScheduler');
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<unknown> | null = null;

  constructor(private readonly collector: Pick<OrphanCollector, 'run'>) {}

  async runOnce(): Promise<CollectionReport | null> {
    if (this.running) return null;
    this.running = true;
    const run = this.collector.run();
    this.inFlight = run;
    try {
      const report = await run;
      this.logger.log(`collection finished scanned=${report.scanned} deleted=${report.deleted} failed=${report.failed}`);
      return report;
    } catch (error) {
      this.logger.error(`collection failed: ${(error as Error).message}`);
      return null;
    } finally {
      this.running = false;
      this.inFlight = null;
    }
  }

  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.runOnce(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Stops the timer and waits for a run in progress to finish, so a shutdown never cuts it in half. */
  async stopAndWait(): Promise<void> {
    this.stop();
    await this.inFlight?.catch(() => undefined);
  }
}
