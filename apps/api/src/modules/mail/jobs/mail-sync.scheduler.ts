import { MAX_STORED_MESSAGES } from '../domain/mail-provider';
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { MaintenanceService } from '../../../platform/maintenance/maintenance.service';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { PostgresJobQueue } from '../../../platform/jobs/postgres-job-queue';
import { drainQueue } from '../../../platform/jobs/drain-queue';
import { MAIL_SYNC_JOB, mailSyncJobHandler } from '../application/mail-sync';
import { PrismaMailSyncStore } from '../infrastructure/prisma-mail-sync-store';
import { PrismaMailBlockedSendersStore } from '../infrastructure/prisma-mail-blocked-senders';
import { PrismaMailTrashAuditPort } from '../infrastructure/prisma-mail-trash-audit';
import { PrismaMailSyncRequests } from '../infrastructure/prisma-mail-sync-requests';
import { GmailClient } from '../infrastructure/gmail-client';
import { manifest } from '../manifest';

const DRAIN_EVERY_MS = 15_000;
/** Each mailbox is read again after this time. The holder can ask for a read at any moment. */
const SYNC_EVERY_MS = 6 * 3_600_000;
/** With blocked senders it is read more often, so their messages do not wait hours in the inbox. */
const BLOCKING_SYNC_EVERY_MS = 15 * 60_000;
const DRAIN_BATCH = 5;
const KEEP_DONE_MS = 7 * 24 * 3_600_000;
/** Gmail allows about 100 full reads per user and per minute; the rest continues in the next run. */
const LIMITS = { maxMessages: MAX_STORED_MESSAGES, maxReadsPerRun: 100 };

/**
 * Reads the connected mailboxes in the background, inside the API process (ADR-0011, ADR-0055).
 * Nothing runs without the Gmail settings, during maintenance or while the application is switched
 * off. One pass at a time: a slow pass is not overlapped by the next timer tick.
 */
@Injectable()
export class MailSyncScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MailSyncScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly maintenance: MaintenanceService,
    private readonly gmail: GmailClient,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.gmail.configured) return;
    this.timer = setInterval(() => void this.run(), DRAIN_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<void> {
    // The caller checks maintenance and counts the work with no await in between (MaintenanceService).
    if (this.running || !this.gmail.configured || this.maintenance.current()) return;
    this.running = true;
    const done = this.maintenance.beginWork();
    try {
      const app = await this.prisma.appInstallation.findUnique({ where: { key: manifest.key }, select: { active: true } });
      if (!app?.active) return;

      const queue = new PostgresJobQueue(this.prisma);
      const store = new PrismaMailSyncStore(this.prisma);
      const blocked = new PrismaMailBlockedSendersStore(this.prisma);
      const audit = new PrismaMailTrashAuditPort(this.prisma);
      const now = new Date();
      // Only this process reads mailboxes, one pass at a time, so a read still marked as running was cut by a restart.
      await queue.releaseStale(now, now, [MAIL_SYNC_JOB]);
      await this.requestDue(store, now);

      const ports = {
        findAccount: store.findAccount.bind(store),
        listStoredIds: store.listStoredIds.bind(store),
        addMetadata: store.addMetadata.bind(store),
        removeMetadata: store.removeMetadata.bind(store),
        listBlockedMessageIds: blocked.listBlockedMessageIds.bind(blocked),
        recordBlockedTrash: (householdId: string, accountId: string, trashedCount: number) =>
          audit.recordTrash({ householdId, accountId, actorUserId: null, trashedCount, byBlock: true, occurredAt: new Date() }),
        saveState: store.saveState.bind(store),
        providerFor: (account: { provider: 'GMAIL' | 'OUTLOOK'; householdId: string; id: string }) => this.gmail.providerFor(account),
        now: () => new Date(),
      };
      const result = await drainQueue(queue, { [MAIL_SYNC_JOB]: mailSyncJobHandler(ports, LIMITS) }, () => new Date(), DRAIN_BATCH);
      // Finished reads are kept a week for diagnosis, then forgotten.
      await queue.purgeDone(new Date(now.getTime() - KEEP_DONE_MS), [MAIL_SYNC_JOB]);
      if (result.failed > 0) this.logger.warn(JSON.stringify({ msg: 'mail_sync_partial', failed: result.failed }));
    } catch (error) {
      this.logger.error(JSON.stringify({ msg: 'mail_sync_failed', error: (error as Error).name }));
    } finally {
      done();
      this.running = false;
    }
  }

  private async requestDue(store: PrismaMailSyncStore, now: Date): Promise<void> {
    const requests = new PrismaMailSyncRequests(this.prisma);
    const pending = new Map<string, Set<string>>();
    const due = await store.listDueAccounts(new Date(now.getTime() - SYNC_EVERY_MS), new Date(now.getTime() - BLOCKING_SYNC_EVERY_MS));
    for (const { id, householdId } of due) {
      const waiting = pending.get(householdId) ?? (await requests.pendingAccountIds(householdId));
      pending.set(householdId, waiting);
      if (!waiting.has(id)) await requests.request(householdId, id);
    }
  }
}
