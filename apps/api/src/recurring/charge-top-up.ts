import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RecurringService } from './recurring.service';

const EVERY_MS = 6 * 3_600_000;

/**
 * Keeps the next expected charges of every active rule materialised. Without it a
 * rule stopped after the six created with it: no commitment, no missing-charge
 * detection. Runs in the API process, at start and every six hours; generating is
 * idempotent. Reads never write.
 */
@Injectable()
export class ChargeTopUp implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ChargeTopUp.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly recurring: RecurringService,
  ) {}

  onApplicationBootstrap(): void {
    void this.run();
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<number> {
    let created = 0;
    try {
      const rules = await this.prisma.recurringRule.findMany({ where: { isActive: true }, select: { id: true, householdId: true } });
      for (const rule of rules) {
        try {
          created += await this.recurring.generateCharges(rule.householdId, rule.id, 6);
        } catch (error) {
          this.logger.error(JSON.stringify({ msg: 'charge_top_up_failed', ruleId: rule.id, error: (error as Error).name }));
        }
      }
    } catch (error) {
      this.logger.error(JSON.stringify({ msg: 'charge_top_up_failed', error: (error as Error).name }));
    }
    return created;
  }
}
