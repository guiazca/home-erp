import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import type { MailSyncState, SyncAccount } from '../application/mail-sync';
import type { MailMessageMetadata } from '../domain/mail-classification';
import type { MailMetadataReader } from '../application/mail-messages.service';

type MetadataRow = Omit<MailMessageMetadata, 'attachmentBytes'> & { attachmentBytes: bigint };

const toMetadata = (r: MetadataRow): MailMessageMetadata => ({
  providerMessageId: r.providerMessageId,
  sender: r.sender,
  subject: r.subject,
  receivedAt: r.receivedAt,
  sizeBytes: r.sizeBytes,
  hasAttachments: r.hasAttachments,
  attachmentBytes: Number(r.attachmentBytes),
  listUnsubscribe: r.listUnsubscribe,
  listUnsubscribePost: r.listUnsubscribePost,
});

export class MailSyncAccountNotFoundError extends Error {
  constructor() {
    super('connected mail account not found in household');
    this.name = 'MailSyncAccountNotFoundError';
  }
}

/**
 * PostgreSQL store for the mail sync job (ADR-0055). Every read and write is bound to a household
 * and an account; an account of another household is treated as absent and nothing is written.
 * Only metadata is stored: the message row has no body or attachment content column.
 */
export class PrismaMailSyncStore implements MailMetadataReader {
  constructor(private readonly prisma: Pick<PrismaService, '$transaction' | 'mailAccount' | 'mailMessageMetadata'>) {}

  async findAccount(householdId: string, accountId: string): Promise<SyncAccount | null> {
    const row = await this.prisma.mailAccount.findFirst({
      where: { id: accountId, householdId },
      select: { id: true, householdId: true, status: true, provider: true },
    });
    return row === null ? null : { id: row.id, householdId: row.householdId, status: row.status, provider: row.provider };
  }

  /** Stored metadata of one account of the household, in no particular order. */
  async listMetadata(householdId: string, accountId: string): Promise<MailMessageMetadata[]> {
    const rows = await this.prisma.mailMessageMetadata.findMany({
      where: { householdId, accountId },
      select: {
        providerMessageId: true,
        sender: true,
        subject: true,
        receivedAt: true,
        sizeBytes: true,
        hasAttachments: true,
        attachmentBytes: true,
        listUnsubscribe: true,
        listUnsubscribePost: true,
      },
    });
    return rows.map(toMetadata);
  }

  async findMetadata(householdId: string, accountId: string, providerMessageId: string): Promise<MailMessageMetadata | null> {
    const row = await this.prisma.mailMessageMetadata.findFirst({ where: { householdId, accountId, providerMessageId } });
    return row === null ? null : toMetadata(row);
  }

  /** Forgets the stored rows of messages moved to the trash. Only rows of this household and account are touched. */
  async removeMetadata(householdId: string, accountId: string, providerMessageIds: string[]): Promise<void> {
    if (providerMessageIds.length === 0) return;
    await this.prisma.mailMessageMetadata.deleteMany({
      where: { householdId, accountId, providerMessageId: { in: providerMessageIds } },
    });
  }

  async listStoredIds(householdId: string, accountId: string): Promise<string[]> {
    const rows = await this.prisma.mailMessageMetadata.findMany({
      where: { householdId, accountId },
      select: { providerMessageId: true },
    });
    return rows.map((r) => r.providerMessageId);
  }

  /** Adds messages in one transaction. A message already stored is left as it is, so a repeated run changes nothing. */
  async addMetadata(householdId: string, accountId: string, messages: MailMessageMetadata[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Writing to the account row locks it, so a disconnection waits for this write and then erases,
      // and a write that comes after the disconnection finds nothing to write to.
      const owned = await tx.mailAccount.updateMany({
        where: { id: accountId, householdId, status: 'CONNECTED' },
        data: { updatedAt: new Date() },
      });
      if (owned.count === 0) {
        throw new MailSyncAccountNotFoundError();
      }

      await tx.mailMessageMetadata.createMany({
        data: messages.map((m) => ({
          id: newId(),
          householdId,
          accountId,
          providerMessageId: m.providerMessageId,
          sender: m.sender,
          subject: m.subject,
          receivedAt: m.receivedAt,
          sizeBytes: m.sizeBytes,
          hasAttachments: m.hasAttachments,
          attachmentBytes: BigInt(m.attachmentBytes),
          listUnsubscribe: m.listUnsubscribe,
          listUnsubscribePost: m.listUnsubscribePost,
        })),
        skipDuplicates: true,
      });
    });
  }

  /** Records how a read went. A disconnected account keeps nothing. */
  async saveState(householdId: string, accountId: string, state: MailSyncState): Promise<void> {
    await this.prisma.mailAccount.updateMany({ where: { id: accountId, householdId, status: 'CONNECTED' }, data: state });
  }

  /**
   * Authorized accounts whose last read is older than `before`, or than `blockingBefore` when they have
   * blocked senders. One that needs a new authorization waits for its holder.
   */
  async listDueAccounts(before: Date, blockingBefore: Date): Promise<{ id: string; householdId: string }[]> {
    return this.prisma.mailAccount.findMany({
      where: {
        status: 'CONNECTED',
        gmailToken: { isNot: null },
        AND: [
          {
            OR: [
              { lastSyncAttemptAt: null },
              { lastSyncAttemptAt: { lt: before } },
              { lastSyncAttemptAt: { lt: blockingBefore }, blockedSenders: { some: {} } },
            ],
          },
          { OR: [{ lastSyncError: null }, { lastSyncError: { not: 'RECONNECT' } }] },
        ],
      },
      select: { id: true, householdId: true },
      orderBy: { connectedAt: 'asc' },
    });
  }
}
