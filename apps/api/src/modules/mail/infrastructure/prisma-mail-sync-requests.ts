import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { PostgresJobQueue } from '../../../platform/jobs/postgres-job-queue';
import type { MailSyncRequests } from '../application/mail-accounts.ports';
import { enqueueMailSync, MAIL_SYNC_JOB } from '../application/mail-sync';

/** Reads asked for through the platform queue (ADR-0011). The worker is jobs/mail-sync.scheduler.ts. */
export class PrismaMailSyncRequests implements MailSyncRequests {
  constructor(private readonly prisma: PrismaService) {}

  async request(householdId: string, accountId: string): Promise<void> {
    const now = new Date();
    const waiting = await this.prisma.backgroundJob.updateMany({
      where: { householdId, kind: MAIL_SYNC_JOB, status: 'queued', payload: { path: ['accountId'], equals: accountId } },
      data: { runAfter: now },
    });
    if (waiting.count > 0) return;
    // A read already running does not count: it may have listed the mailbox before what the holder wants to see.
    await enqueueMailSync(new PostgresJobQueue(this.prisma), householdId, accountId, now);
  }

  async pendingAccountIds(householdId: string): Promise<Set<string>> {
    const jobs = await this.prisma.backgroundJob.findMany({
      where: { householdId, kind: MAIL_SYNC_JOB, status: { in: ['queued', 'running'] } },
      select: { payload: true },
    });
    return new Set(jobs.map((job) => (job.payload as { accountId: string }).accountId));
  }
}
