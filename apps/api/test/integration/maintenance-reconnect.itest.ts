import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../../src/prisma/prisma.service';
import { connect } from './helpers';

/**
 * BKP-018: after a restore the API could answer 500 to everything until it was
 * restarted, when a query ran while the connections were being renewed (the health
 * check does, and maintenance lets it through).
 */
const { prisma } = connect();
// A second client, with one connection, plays the restore that terminates the others.
const single = new URL(process.env.TEST_DATABASE_URL!);
single.searchParams.set('connection_limit', '1');
const restore = new PrismaClient({ datasourceUrl: single.toString() });

const query = () => prisma.$queryRaw`SELECT 1`;

/** Opens the whole pool, so that every connection is dead after the termination. */
const fillPool = () => Promise.all(Array.from({ length: 64 }, () => prisma.$executeRaw`SELECT pg_sleep(0.05)`));

const terminateOthers = () =>
  restore.$executeRaw`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'`;

async function failures(count: number): Promise<string[]> {
  const results = await Promise.allSettled(Array.from({ length: count }, () => prisma.$executeRaw`SELECT pg_sleep(0.02)`));
  return results.flatMap((r) => (r.status === 'rejected' ? [String((r.reason as Error).message).trim().split('\n').at(-1)!] : []));
}

describe('renewing the connections after a restore', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await restore.$connect();
  });

  afterAll(async () => {
    await restore.$disconnect();
    await prisma.$disconnect();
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
      await expect(unreachable.renewConnections(0, 1_500)).rejects.toThrow(/não recuperaram/);
    } finally {
      process.env.DATABASE_URL = real;
      // Giving up leaves connection attempts under way, and disconnecting reports them.
      await unreachable.$disconnect().catch(() => undefined);
    }
  }, 60_000);
});
