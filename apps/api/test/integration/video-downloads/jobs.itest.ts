/**
 * Download jobs against a real PostgreSQL: the partial unique index, the household foreign key and
 * the recovery after a restart. Synthetic data only.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from '../helpers';
import { PrismaDownloadJobRepository } from '../../../src/modules/video-downloads/infrastructure/prisma-job-repository';
import type { DownloadJobRecord } from '../../../src/modules/video-downloads/application/job-service';
import { newId } from '../../../src/shared/id';

const { prisma } = connect();
const repo = new PrismaDownloadJobRepository(prisma as unknown as ConstructorParameters<typeof PrismaDownloadJobRepository>[0]);
const households: string[] = [];

function job(householdId: string, over: Partial<DownloadJobRecord> = {}): DownloadJobRecord {
  const now = new Date();
  return {
    id: newId(),
    householdId,
    sourceUrl: 'https://www.youtube.com/watch?v=abc123',
    formatId: 'best',
    title: null,
    state: 'queued',
    attempt: 0,
    bytes: 0n,
    progress: null,
    failureReason: null,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

async function household(label: string): Promise<string> {
  const { householdId } = await makeHousehold(prisma, label);
  households.push(householdId);
  return householdId;
}

afterAll(async () => {
  await prisma.household.deleteMany({ where: { id: { in: households } } });
});

describe('download jobs (PostgreSQL)', () => {
  it('accepts one active job per video and format in each household', async () => {
    const a = await household('VD-A');
    const b = await household('VD-B');
    await repo.insert(job(a));

    await expect(repo.insert(job(a))).rejects.toMatchObject({ code: 'P2002' });
    await repo.insert(job(a, { state: 'failed' }));
    await repo.insert(job(b));
  });

  it('deletes the jobs with their household', async () => {
    const a = await household('VD-C');
    await repo.insert(job(a));

    await prisma.household.delete({ where: { id: a } });

    expect(await prisma.downloadJob.count({ where: { householdId: a } })).toBe(0);
  });

  it('puts an interrupted job back in the queue, and fails it after three attempts', async () => {
    const a = await household('VD-D');
    const first = job(a, { state: 'running', attempt: 1 });
    const third = job(a, { state: 'running', attempt: 3, formatId: 'audio' });
    await repo.insert(first);
    await repo.insert(third);

    await repo.recoverInterrupted(new Date());

    await expect(repo.find(a, first.id)).resolves.toMatchObject({ state: 'queued' });
    await expect(repo.find(a, third.id)).resolves.toMatchObject({ state: 'failed', failureReason: 'interrupted' });
  });
});
