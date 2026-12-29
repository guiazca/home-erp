import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { describe, expect, it, vi } from 'vitest';
import { PrismaDownloadJobRepository } from './prisma-job-repository';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const JOB_ID = '0190b0a0-0000-7000-8000-0000000000f1';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    householdId: HOUSE_A,
    sourceUrl: 'https://youtu.be/abc123',
    formatId: 'video-720',
    state: 'RUNNING',
    attempt: 1,
    bytes: 10n,
    progress: null,
    failureReason: null,
    createdAt: new Date('2026-12-25T10:00:00Z'),
    updatedAt: new Date('2026-12-25T10:05:00Z'),
    ...overrides,
  };
}

function fakePrisma() {
  const delegate = {
    findMany: vi.fn().mockResolvedValue([row()]),
    findFirst: vi.fn().mockResolvedValue(row()),
    create: vi.fn().mockResolvedValue(row()),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  return { prisma: { downloadJob: delegate } as unknown as PrismaService, delegate };
}

describe('PrismaDownloadJobRepository', () => {
  it('filters every read by household and maps the database state to the domain state', async () => {
    const { prisma, delegate } = fakePrisma();
    const repo = new PrismaDownloadJobRepository(prisma);

    const jobs = await repo.list(HOUSE_A);
    expect(delegate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { householdId: HOUSE_A } }));
    expect(jobs[0]).toMatchObject({ state: 'running', bytes: 10n, attempt: 1 });

    expect(await repo.find(HOUSE_A, JOB_ID)).toMatchObject({ id: JOB_ID, state: 'running' });
    expect(delegate.findFirst).toHaveBeenCalledWith({ where: { id: JOB_ID, householdId: HOUSE_A } });
  });

  it('returns null when the job is not found for the household', async () => {
    const { prisma, delegate } = fakePrisma();
    delegate.findFirst.mockResolvedValueOnce(null);
    expect(await new PrismaDownloadJobRepository(prisma).find(HOUSE_A, JOB_ID)).toBeNull();
  });

  it('writes new jobs with the domain state mapped to the database enum', async () => {
    const { prisma, delegate } = fakePrisma();
    const now = new Date('2026-12-25T10:00:00Z');
    await new PrismaDownloadJobRepository(prisma).insert({
      id: JOB_ID,
      householdId: HOUSE_A,
      sourceUrl: 'https://youtu.be/abc123',
      formatId: 'video-720',
      title: null,
      state: 'queued',
      attempt: 0,
      bytes: 0n,
      progress: null,
      failureReason: null,
      createdAt: now,
      updatedAt: now,
    });
    expect(delegate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ householdId: HOUSE_A, state: 'QUEUED' }),
    });
  });

  it('lists the oldest queued jobs across households with identifiers only', async () => {
    const { prisma, delegate } = fakePrisma();
    delegate.findMany.mockResolvedValueOnce([{ id: JOB_ID, householdId: HOUSE_A }]);
    const refs = await new PrismaDownloadJobRepository(prisma).findQueued(3);
    expect(delegate.findMany).toHaveBeenCalledWith({
      where: { state: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
      take: 3,
      select: { id: true, householdId: true },
    });
    expect(refs).toEqual([{ householdId: HOUSE_A, jobId: JOB_ID }]);
  });

  it('transitions only from the expected state and reports whether it won the write', async () => {
    const { prisma, delegate } = fakePrisma();
    const repo = new PrismaDownloadJobRepository(prisma);

    expect(await repo.transition(HOUSE_A, JOB_ID, 'queued', { state: 'running', attempt: 1 })).toBe(true);
    expect(delegate.updateMany).toHaveBeenLastCalledWith({
      where: { id: JOB_ID, householdId: HOUSE_A, state: 'QUEUED' },
      data: { state: 'RUNNING', attempt: 1 },
    });

    delegate.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repo.transition(HOUSE_A, JOB_ID, 'queued', { state: 'cancelled' })).toBe(false);
  });

  it('updates only rows of the household and maps the state patch', async () => {
    const { prisma, delegate } = fakePrisma();
    await new PrismaDownloadJobRepository(prisma).update(HOUSE_A, JOB_ID, { state: 'cancelled', failureReason: 'user' });
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: JOB_ID, householdId: HOUSE_A },
      data: { state: 'CANCELLED', failureReason: 'user' },
    });
  });
});
