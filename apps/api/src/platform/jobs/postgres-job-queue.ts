import { Prisma, type PrismaClient } from '@prisma/client';
import { newId } from '../../shared/id';
import type { Job, NewJob } from './in-memory-job-queue';
import { LOST_WORKER, MAX_ATTEMPTS, retryDelayMs } from './retry-policy';

type Db = Pick<PrismaClient, '$queryRaw' | '$executeRaw' | 'backgroundJob'>;

/**
 * PostgreSQL queue with the same rules as InMemoryJobQueue (see in-memory-job-queue.ts).
 * Claims use FOR UPDATE SKIP LOCKED, so concurrent workers never take the same job.
 * Delivery is at least once (ADR-0011): a handler must be safe to run twice.
 */
export class PostgresJobQueue {
  constructor(private readonly db: Db) {}

  /** `db` may be the transaction of the business write, so both are stored or neither is. */
  async enqueue(input: NewJob, db: Pick<Db, 'backgroundJob'> = this.db): Promise<string> {
    const id = newId();
    await db.backgroundJob.create({
      data: { id, householdId: input.householdId, kind: input.kind, payload: input.payload as object, runAfter: input.runAfter },
    });
    return id;
  }

  /** Oldest due job (of the given kinds, when named), moved to running in one statement. Returns null when nothing is due. */
  async claimNext(now: Date, kinds?: readonly string[]): Promise<Job | null> {
    const rows = await this.db.$queryRaw<Job[]>`
      UPDATE core.jobs AS j
      SET status = 'running', attempts = j.attempts + 1, "startedAt" = ${now}
      FROM (
        SELECT id FROM core.jobs
        WHERE status = 'queued' AND "runAfter" <= ${now} ${ofKinds(kinds)}
        ORDER BY "runAfter", id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      ) AS due
      WHERE j.id = due.id
      RETURNING j.id, j."householdId", j.kind, j.payload, j."runAfter", j.attempts, j."startedAt", j.status, j."lastError"`;
    return rows[0] ?? null;
  }

  async complete(id: string): Promise<void> {
    await this.db.backgroundJob.updateMany({ where: { id, status: 'running' }, data: { status: 'done', startedAt: null } });
  }

  async fail(id: string, error: string, now: Date): Promise<void> {
    const job = await this.db.backgroundJob.findUnique({ where: { id }, select: { attempts: true } });
    if (!job) return;
    // Conditional on the run that was read: if another worker took the job meanwhile, nothing changes.
    await this.db.backgroundJob.updateMany({
      where: { id, status: 'running', attempts: job.attempts },
      data: {
        lastError: error,
        startedAt: null,
        ...(job.attempts >= MAX_ATTEMPTS
          ? { status: 'dead' }
          : { status: 'queued', runAfter: new Date(now.getTime() + retryDelayMs(job.attempts)) }),
      },
    });
  }

  /** Puts a claimed job back for later. The run does not count as an attempt. */
  async defer(id: string, runAfter: Date): Promise<void> {
    await this.db.backgroundJob.updateMany({
      where: { id, status: 'running' },
      data: { status: 'queued', startedAt: null, runAfter, attempts: { decrement: 1 } },
    });
  }

  /** Forgets finished jobs of the named kinds that were due before `dueBefore`. Dead jobs stay, to be looked at. */
  async purgeDone(dueBefore: Date, kinds: readonly string[]): Promise<number> {
    const { count } = await this.db.backgroundJob.deleteMany({
      where: { status: 'done', runAfter: { lt: dueBefore }, kind: { in: [...kinds] } },
    });
    return count;
  }

  /** Jobs left running by a worker that died: retried now, or dead after the last attempt. */
  releaseStale(startedBefore: Date, now: Date, kinds?: readonly string[]): Promise<number> {
    return this.db.$executeRaw`
      UPDATE core.jobs
      SET status = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN 'dead' ELSE 'queued' END,
          "runAfter" = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN "runAfter" ELSE ${now} END,
          "startedAt" = NULL,
          "lastError" = ${LOST_WORKER}
      WHERE status = 'running' AND "startedAt" < ${startedBefore} ${ofKinds(kinds)}`;
  }
}

/** Empty when no kind is named; an empty list matches nothing. */
const ofKinds = (kinds: readonly string[] | undefined): Prisma.Sql =>
  kinds === undefined ? Prisma.empty : Prisma.sql`AND kind = ANY(${[...kinds]})`;
