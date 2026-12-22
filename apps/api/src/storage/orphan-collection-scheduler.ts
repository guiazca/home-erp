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

  constructor(private readonly collector: Pick<OrphanCollector, 'run'>) {}

  async runOnce(): Promise<CollectionReport | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const report = await this.collector.run();
      this.logger.log(`collection finished scanned=${report.scanned} deleted=${report.deleted} failed=${report.failed}`);
      return report;
    } catch (error) {
      this.logger.error(`collection failed: ${(error as Error).message}`);
      return null;
    } finally {
      this.running = false;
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
}
