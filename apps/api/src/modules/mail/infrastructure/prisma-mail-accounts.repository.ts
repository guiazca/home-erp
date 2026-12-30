import type { MailAccount } from '@prisma/client';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { MailAccountRecord, MailAccountsRepository, MailSyncErrorCode } from '../application/mail-accounts.ports';

/** Prisma adapter. Every query carries householdId (AGENTS.md: no private query without it). */
export class PrismaMailAccountsRepository implements MailAccountsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listByHousehold(householdId: string): Promise<MailAccountRecord[]> {
    const rows = await this.prisma.mailAccount.findMany({ where: { householdId }, include: RELATED, orderBy: { connectedAt: 'asc' } });
    return rows.map(toRecord);
  }

  async findById(householdId: string, id: string): Promise<MailAccountRecord | null> {
    const row = await this.prisma.mailAccount.findFirst({ where: { id, householdId }, include: RELATED });
    return row ? toRecord(row) : null;
  }

  async insert(record: MailAccountRecord): Promise<void> {
    // Both are read from related rows, never written to the account row.
    const { holderActive: _holderActive, authorized: _authorized, ...data } = record;
    await this.prisma.mailAccount.create({ data });
  }

  async update(
    householdId: string,
    id: string,
    patch: Partial<Pick<MailAccountRecord, 'ownerVisible' | 'status' | 'disconnectedAt'>>,
  ): Promise<void> {
    if (patch.status !== 'DISCONNECTED') {
      await this.prisma.mailAccount.updateMany({ where: { id, householdId }, data: patch });
      return;
    }
    // Disconnecting erases the metadata, the blocked senders, the tokens and any pending authorization in the same
    // transaction (ADR-0055, point 3 and default 4).
    await this.prisma.$transaction([
      this.prisma.mailAccount.updateMany({ where: { id, householdId }, data: patch }),
      this.prisma.mailMessageMetadata.deleteMany({ where: { accountId: id, householdId } }),
      this.prisma.mailBlockedSender.deleteMany({ where: { accountId: id, householdId } }),
      this.prisma.mailGmailToken.deleteMany({ where: { accountId: id, householdId } }),
      this.prisma.mailPendingGmailAuthorization.deleteMany({ where: { accountId: id, householdId } }),
    ]);
  }
}

/** The holder's status comes from the person row. Of the grant, only its existence is read, never a token. */
const RELATED = { holder: { select: { isActive: true } }, gmailToken: { select: { accountId: true } } } as const;

type AccountWithRelated = MailAccount & { holder: { isActive: boolean }; gmailToken: { accountId: string } | null };

function toRecord(row: AccountWithRelated): MailAccountRecord {
  return {
    id: row.id,
    householdId: row.householdId,
    holderPersonId: row.holderPersonId,
    provider: row.provider,
    label: row.label,
    providerAccountRef: row.providerAccountRef,
    status: row.status,
    ownerVisible: row.ownerVisible,
    holderActive: row.holder.isActive,
    connectedAt: row.connectedAt,
    disconnectedAt: row.disconnectedAt,
    authorized: row.gmailToken !== null,
    lastSyncedAt: row.lastSyncedAt,
    lastSyncError: row.lastSyncError as MailSyncErrorCode | null, // CHECK in the migration
  };
}
