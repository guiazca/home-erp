import type { DownloadJob, DownloadJobState, Prisma } from '@prisma/client';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { DownloadJobPatch, DownloadJobRecord, DownloadJobRepository } from '../application/job-service';
import type { JobState } from '../domain/job-state';
import type { QueuedRef } from '../jobs/download-worker';

const MAX_ATTEMPTS = 3;

const STATE_TO_DB: Record<JobState, DownloadJobState> = {
  queued: 'QUEUED',
  running: 'RUNNING',
  completed: 'COMPLETED',
  failed: 'FAILED',
  cancelled: 'CANCELLED',
};

const STATE_FROM_DB: Record<DownloadJobState, JobState> = {
  QUEUED: 'queued',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
};

function toRecord(row: DownloadJob): DownloadJobRecord {
  return {
    id: row.id,
    householdId: row.householdId,
    sourceUrl: row.sourceUrl,
    formatId: row.formatId,
    title: row.title,
    state: STATE_FROM_DB[row.state],
    attempt: row.attempt,
    bytes: row.bytes,
    progress: row.progressPercent,
    failureReason: row.failureReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class PrismaDownloadJobRepository implements DownloadJobRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(householdId: string): Promise<DownloadJobRecord[]> {
    const rows = await this.prisma.downloadJob.findMany({ where: { householdId }, orderBy: { createdAt: 'desc' } });
    return rows.map(toRecord);
  }

  async find(householdId: string, jobId: string): Promise<DownloadJobRecord | null> {
    const row = await this.prisma.downloadJob.findFirst({ where: { id: jobId, householdId } });
    return row ? toRecord(row) : null;
  }

  async insert(record: DownloadJobRecord): Promise<void> {
    await this.prisma.downloadJob.create({
      data: {
        id: record.id,
        householdId: record.householdId,
        sourceUrl: record.sourceUrl,
        formatId: record.formatId,
        title: record.title,
        state: STATE_TO_DB[record.state],
        attempt: record.attempt,
        bytes: record.bytes,
        progressPercent: record.progress,
        failureReason: record.failureReason,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
    });
  }

  /** System query for the worker: identifiers only, oldest first. The executor reads each job within its household. */
  async findQueued(limit: number): Promise<QueuedRef[]> {
    const rows = await this.prisma.downloadJob.findMany({
      where: { state: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { id: true, householdId: true },
    });
    return rows.map((row) => ({ householdId: row.householdId, jobId: row.id }));
  }

  /**
   * System write for the worker at boot: a job still running belongs to a process that stopped
   * (the worker lives in the single API process). It goes back to the queue, unless it has already
   * been tried MAX_ATTEMPTS times: a download that takes the process down must not do it for ever.
   */
  async recoverInterrupted(now: Date): Promise<void> {
    await this.prisma.downloadJob.updateMany({
      where: { state: 'RUNNING', attempt: { lt: MAX_ATTEMPTS } },
      data: { state: 'QUEUED', progressPercent: null, updatedAt: now },
    });
    await this.prisma.downloadJob.updateMany({
      where: { state: 'RUNNING' },
      data: { state: 'FAILED', failureReason: 'interrupted', updatedAt: now },
    });
  }

  async update(householdId: string, jobId: string, patch: DownloadJobPatch): Promise<void> {
    await this.prisma.downloadJob.updateMany({ where: { id: jobId, householdId }, data: toData(patch) });
  }

  /** Conditional write: the row must still be in `from`, so a concurrent writer makes this return false. */
  async transition(householdId: string, jobId: string, from: JobState, patch: DownloadJobPatch): Promise<boolean> {
    const result = await this.prisma.downloadJob.updateMany({
      where: { id: jobId, householdId, state: STATE_TO_DB[from] },
      data: toData(patch),
    });
    return result.count === 1;
  }

  async remove(householdId: string, jobId: string, from: JobState): Promise<boolean> {
    const result = await this.prisma.downloadJob.deleteMany({ where: { id: jobId, householdId, state: STATE_TO_DB[from] } });
    return result.count === 1;
  }
}

function toData(patch: DownloadJobPatch): Prisma.DownloadJobUpdateManyMutationInput {
  return {
    ...(patch.state !== undefined && { state: STATE_TO_DB[patch.state] }),
    ...(patch.attempt !== undefined && { attempt: patch.attempt }),
    ...(patch.bytes !== undefined && { bytes: patch.bytes }),
    ...(patch.title !== undefined && { title: patch.title }),
    ...(patch.progress !== undefined && { progressPercent: patch.progress }),
    ...(patch.failureReason !== undefined && { failureReason: patch.failureReason }),
    ...(patch.updatedAt !== undefined && { updatedAt: patch.updatedAt }),
  };
}
