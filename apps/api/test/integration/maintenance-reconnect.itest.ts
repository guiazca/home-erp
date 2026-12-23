import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { refusalOf } from './refusal-text';
import { assertDisposableDatabaseUrl } from './database-guard';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../../src/platform/prisma/prisma.service';

/**
 * BKP-018: after a restore the API could answer 500 to everything until it was
 * restarted, when a query ran while the connections were being renewed (the health
 * check does, and maintenance lets it through).
 *
 * The suite shares one database between files. The "restore" below therefore ends only
 * the connections of THIS test's client, identified by a unique application_name, and
 * never those of other files running at the same time.
 */
const APP_NAME = `reconnect-${randomUUID()}`;
// Mesma guarda que connect(): este ficheiro termina ligações, por isso o alvo tem de ser descartável.
const TEST_URL = assertDisposableDatabaseUrl(process.env.TEST_DATABASE_URL);
const own = new URL(TEST_URL);
own.searchParams.set('application_name', APP_NAME);
// Prisma reads DATABASE_URL while it starts: it points at this file's own client for the
// whole file, and the previous value comes back in afterAll.
const realUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = own.toString();
const prisma = new PrismaService();

// A second client, with one connection, plays the restore that terminates the others.
const single = new URL(TEST_URL);
single.searchParams.set('connection_limit', '1');
const restore = new PrismaClient({ datasourceUrl: single.toString() });

const query = () => prisma.$queryRaw`SELECT 1`;

/** Opens the whole pool, so that every connection is dead after the termination. */
const fillPool = () => Promise.all(Array.from({ length: 64 }, () => prisma.$executeRaw`SELECT pg_sleep(0.05)`));

const terminateOthers = () =>
  restore.$executeRaw`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE application_name = ${APP_NAME} AND pid <> pg_backend_pid() AND backend_type = 'client backend'`;

async function failures(count: number): Promise<string[]> {
  const results = await Promise.allSettled(Array.from({ length: count }, () => prisma.$executeRaw`SELECT pg_sleep(0.02)`));
  return results.flatMap((r) =>
    r.status === 'rejected'
      ? [
          String((r.reason as Error).message)
            .trim()
            .split('\n')
            .at(-1)!,
        ]
      : [],
  );
}

describe('renewing the connections after a restore', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await restore.$connect();
  });

  afterAll(async () => {
    await restore.$disconnect();
    await prisma.$disconnect();
    process.env.DATABASE_URL = realUrl;
  });

  it('leaves no dead connection behind: the next requests all work', async () => {
    await fillPool();
    await terminateOthers();
    await prisma.renewConnections();
    expect(await failures(200)).toEqual([]);
  }, 60_000);

  // The health check is let through during maintenance, and nothing guarantees
  // that no periodic job queries at that moment either.
  it('still works afterwards when health checks and other queries run meanwhile', async () => {
    await fillPool();
    let renewing = true;
    const callers = Array.from({ length: 8 }, async (_, i) => {
      while (renewing) {
        await (i % 2 ? prisma.isHealthy() : query()).catch(() => undefined);
        await new Promise((r) => setImmediate(r));
      }
    });
    await terminateOthers();
    await prisma.renewConnections();
    renewing = false;
    await Promise.all(callers);
    expect(await failures(200)).toEqual([]);
  }, 60_000);

  it('gives up, instead of hanging, when the database cannot be reached', async () => {
    // The client reads the address from the environment: nothing listens on this port.
    const real = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://nobody@127.0.0.1:9/nothing_it?connect_timeout=1';
    const unreachable = new PrismaService();
    try {
      await expect(await refusalOf(unreachable.renewConnections(0, 1_500))).toMatch(/não recuperaram/);
    } finally {
      process.env.DATABASE_URL = real;
      // Giving up leaves connection attempts under way, and disconnecting reports them.
      await unreachable.$disconnect().catch(() => undefined);
    }
  }, 60_000);
});
