import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import type { BlockedSender, MailBlockedSendersStore } from '../application/mail-blocked-senders.service';

/** PostgreSQL store of the blocked senders. Every query is bound to a household and an account. */
export class PrismaMailBlockedSendersStore implements MailBlockedSendersStore {
  constructor(private readonly prisma: Pick<PrismaService, '$transaction' | '$queryRaw' | 'mailBlockedSender'>) {}

  async list(householdId: string, accountId: string): Promise<BlockedSender[]> {
    const rows = await this.prisma.mailBlockedSender.findMany({ where: { householdId, accountId }, orderBy: { sender: 'asc' } });
    return rows.map((row) => ({ sender: row.sender, blockedAt: row.createdAt }));
  }

  async add(householdId: string, accountId: string, sender: string, blockedAt: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Writing to the account row locks it, so a disconnection at the same time leaves no block behind.
      const owned = await tx.mailAccount.updateMany({
        where: { id: accountId, householdId, status: 'CONNECTED' },
        data: { updatedAt: new Date() },
      });
      if (owned.count === 0) return false;
      const added = await tx.mailBlockedSender.createMany({
        data: [{ id: newId(), householdId, accountId, sender, createdAt: blockedAt }],
        skipDuplicates: true,
      });
      return added.count > 0;
    });
  }

  async remove(householdId: string, accountId: string, sender: string): Promise<boolean> {
    const removed = await this.prisma.mailBlockedSender.deleteMany({ where: { householdId, accountId, sender } });
    return removed.count > 0;
  }

  /** Stored messages that a blocked sender wrote after the block. Earlier ones stay for the person to decide. */
  async listBlockedMessageIds(householdId: string, accountId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT m."providerMessageId" AS "id"
      FROM "mail"."MailMessageMetadata" m
      JOIN "mail"."MailBlockedSender" b ON b."accountId" = m."accountId" AND b."householdId" = m."householdId" AND b."sender" = m."sender"
      WHERE m."householdId" = ${householdId}::uuid AND m."accountId" = ${accountId}::uuid AND m."receivedAt" >= b."createdAt"
      ORDER BY m."receivedAt", m."providerMessageId"`;
    return rows.map((row) => row.id);
  }
}
