import { MAX_ATTEMPTS, retryDelayMs } from './retry-policy';
import type { Job } from './in-memory-job-queue';

/** Minimal SQL port. The Prisma transaction client implements it, so this file has no Prisma import. */
export type SqlRunner = {
  query<R = Record<string, unknown>>(sql: string, params: unknown[]): Promise<R[]>;
  transaction<T>(work: (tx: SqlRunner) => Promise<T>): Promise<T>;
};

/** Table in the platform schema. Created by the migration that accompanies this adapter. */
export const JOBS_TABLE = 'core.jobs';

type JobRow = {
  id: string;
  kind: string;
  payload: unknown;
  runAfter: Date;
  attempts: number;
  status: Job['status'];
  lastError: string | null;
};

/**
 * PostgreSQL queue with the same rules as InMemoryJobQueue (see in-memory-job-queue.ts).
 * Claims use FOR UPDATE SKIP LOCKED, so concurrent workers never take the same job.
 */
export class PostgresJobQueue {
  constructor(private readonly sql: SqlRunner) {}

  async enqueue(input: { kind: string; payload: unknown; runAfter: Date }): Promise<string> {
    const rows = await this.sql.query<{ id: string }>(
      `INSERT INTO ${JOBS_TABLE} (id, kind, payload, "runAfter", attempts, status)
       VALUES (gen_random_uuid(), $1, $2::jsonb, $3, 0, 'queued')
       RETURNING id`,
      [input.kind, JSON.stringify(input.payload), input.runAfter],
    );
    const row = rows[0];
    if (!row) throw new Error('INSERT into the job queue returned no row');
    return row.id;
  }

  /** Oldest due job, moved to running in one statement. Returns null when nothing is due. */
  async claimNext(now: Date): Promise<Job | null> {
    const rows = await this.sql.query<JobRow>(
      `WITH due AS (
         SELECT id FROM ${JOBS_TABLE}
         WHERE status = 'queued' AND "runAfter" <= $1
         ORDER BY "runAfter" ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE ${JOBS_TABLE} AS j
       SET status = 'running', attempts = j.attempts + 1
       FROM due
       WHERE j.id = due.id
       RETURNING j.id, j.kind, j.payload, j."runAfter", j.attempts, j.status, j."lastError"`,
      [now],
    );
    const row = rows[0];
    return row ? { ...row, runAfter: new Date(row.runAfter) } : null;
  }

  async complete(id: string): Promise<void> {
    await this.sql.query(`UPDATE ${JOBS_TABLE} SET status = 'done' WHERE id = $1`, [id]);
  }

  async fail(id: string, error: string, now: Date): Promise<void> {
    await this.sql.transaction(async (tx) => {
      const rows = await tx.query<{ attempts: number }>(
        `SELECT attempts FROM ${JOBS_TABLE} WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = rows[0];
      if (!row) return;
      if (row.attempts >= MAX_ATTEMPTS) {
        await tx.query(
          `UPDATE ${JOBS_TABLE} SET status = 'dead', "lastError" = $2 WHERE id = $1`,
          [id, error],
        );
        return;
      }
      const runAfter = new Date(now.getTime() + retryDelayMs(row.attempts));
      await tx.query(
        `UPDATE ${JOBS_TABLE} SET status = 'queued', "lastError" = $2, "runAfter" = $3 WHERE id = $1`,
        [id, error, runAfter],
      );
    });
  }
}
