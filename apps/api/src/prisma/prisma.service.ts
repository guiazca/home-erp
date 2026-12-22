import { Injectable, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { textOrCode } from '../http/error-catalog';

/** Longer than the 15 s after which the pool retests a connection before handing it out. */
const RETEST_WINDOW_MS = 16_000;
/** More queries at once than the pool holds (physical CPUs × 2 + 1), so that a round reaches all of it. */
const ROUND_SIZE = 64;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      log:
        process.env.NODE_ENV === 'development'
          ? [{ emit: 'event', level: 'query' }, 'warn', 'error']
          : ['warn', 'error'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Ligado ao PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * For the end of a restore, which terminates every database connection. Returns
   * once the pool serves again: it waits until the pool retests what it holds
   * (the dead connections are then dropped without any request seeing them) and
   * then requires two rounds of queries without a failure.
   *
   * It must never `$disconnect()`: a query that starts while Prisma is stopping
   * the engine (the health check does) leaves it «not yet connected» until the
   * process is restarted, and disconnecting again does not repair it.
   */
  async renewConnections(settleMs = RETEST_WINDOW_MS, timeoutMs = 45_000): Promise<void> {
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const deadline = Date.now() + timeoutMs;
    const gaveUp = () => new Error(textOrCode('DB_RECONNECT_TIMEOUT'));
    await pause(settleMs);
    for (let clean = 0; clean < 2; ) {
      let timer: NodeJS.Timeout | undefined;
      // The limit holds even for a query that never answers.
      const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(gaveUp()), Math.max(0, deadline - Date.now()));
      });
      const queries = Promise.allSettled(Array.from({ length: ROUND_SIZE }, () => this.$executeRaw`SELECT pg_sleep(0.01)`));
      const round = await Promise.race([queries, limit]).finally(() => clearTimeout(timer));
      if (round.every((r) => r.status === 'fulfilled')) {
        clean++;
        continue;
      }
      clean = 0;
      if (Date.now() >= deadline) throw gaveUp();
      await pause(500);
    }
  }

  /** Verificação de prontidão. Usada por /health/ready. */
  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
