import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import type { SyncAccount } from '../application/mail-sync';
import type { MailMessageMetadata } from '../domain/mail-classification';

/** Rows per insert. Keeps each statement well under PostgreSQL's bound-parameter limit. */
const INSERT_BATCH = 500;

export class MailSyncAccountNotFoundError extends Error {
  constructor() {
    super('mail account not found in household');
    this.name = 'MailSyncAccountNotFoundError';
  }
}

/**
 * PostgreSQL store for the mail sync job (ADR-0055). Every read and write is bound to a household
 * and an account; an account of another household is treated as absent and nothing is written.
 * Only metadata is stored: the message row has no body or attachment content column.
 */
export class PrismaMailSyncStore {
  constructor(private readonly prisma: Pick<PrismaService, '$transaction' | 'mailAccount' | 'mailMessageMetadata'>) {}

  async findAccount(householdId: string, accountId: string): Promise<SyncAccount | null> {
    const row = await this.prisma.mailAccount.findFirst({
      where: { id: accountId, householdId },
      select: { id: true, householdId: true, status: true },
    });
    return row === null ? null : { id: row.id, householdId: row.householdId, status: row.status };
  }

  /** Replaces the stored metadata of the account in one transaction, so a failed sync leaves the old rows. */
  async storeMetadata(householdId: string, accountId: string, messages: MailMessageMetadata[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const owned = await tx.mailAccount.findFirst({ where: { id: accountId, householdId }, select: { id: true } });
      if (owned === null) {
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
