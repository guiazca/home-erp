import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import type { SyncAccount } from '../application/mail-sync';
import type { MailMessageMetadata } from '../domain/mail-classification';
import type { MailMetadataReader } from '../application/mail-messages.service';

/** Rows per insert. Keeps each statement well under PostgreSQL's bound-parameter limit. */
const INSERT_BATCH = 500;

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
      },
    });
    return rows.map((r) => ({
      providerMessageId: r.providerMessageId,
      sender: r.sender,
      subject: r.subject,
      receivedAt: r.receivedAt,
      sizeBytes: r.sizeBytes,
      hasAttachments: r.hasAttachments,
      attachmentBytes: Number(r.attachmentBytes),
      listUnsubscribe: r.listUnsubscribe,
    }));
  }

  /** Forgets the stored rows of messages moved to the trash. Only rows of this household and account are touched. */
  async removeMetadata(householdId: string, accountId: string, providerMessageIds: string[]): Promise<void> {
    if (providerMessageIds.length === 0) return;
    await this.prisma.mailMessageMetadata.deleteMany({
      where: { householdId, accountId, providerMessageId: { in: providerMessageIds } },
    });
  }

  /** Replaces the stored metadata of the account in one transaction, so a failed sync leaves the old rows. */
  async storeMetadata(householdId: string, accountId: string, messages: MailMessageMetadata[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Writing to the account row locks it, so a disconnection waits for this sync and then erases,
      // and a sync that comes after the disconnection finds nothing to write to.
      const owned = await tx.mailAccount.updateMany({
        where: { id: accountId, householdId, status: 'CONNECTED' },
        data: { updatedAt: new Date() },
      });
      if (owned.count === 0) {
        throw new MailSyncAccountNotFoundError();
      }

      await tx.mailMessageMetadata.deleteMany({ where: { accountId, householdId } });

      const rows = messages.map((m) => ({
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
      }));
      for (let i = 0; i < rows.length; i += INSERT_BATCH) {
        await tx.mailMessageMetadata.createMany({ data: rows.slice(i, i + INSERT_BATCH) });
      }
    });
  }
}
