import type { MailAccount } from '@prisma/client';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { MailAccountRecord, MailAccountsRepository } from '../application/mail-accounts.ports';

/** Prisma adapter. Every query carries householdId (AGENTS.md: no private query without it). */
export class PrismaMailAccountsRepository implements MailAccountsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listByHousehold(householdId: string): Promise<MailAccountRecord[]> {
    const rows = await this.prisma.mailAccount.findMany({ where: { householdId }, orderBy: { connectedAt: 'asc' } });
    return rows.map(toRecord);
  }

  async findById(householdId: string, id: string): Promise<MailAccountRecord | null> {
    const row = await this.prisma.mailAccount.findFirst({ where: { id, householdId } });
    return row ? toRecord(row) : null;
  }

  async insert(record: MailAccountRecord): Promise<void> {
    await this.prisma.mailAccount.create({ data: { ...record } });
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
    // Disconnecting erases the metadata, the tokens and any pending authorization in the same
    // transaction (ADR-0055, point 3 and default 4).
    await this.prisma.$transaction([
      this.prisma.mailAccount.updateMany({ where: { id, householdId }, data: patch }),
      this.prisma.mailMessageMetadata.deleteMany({ where: { accountId: id, householdId } }),
      this.prisma.mailGmailToken.deleteMany({ where: { accountId: id, householdId } }),
      this.prisma.mailPendingGmailAuthorization.deleteMany({ where: { accountId: id, householdId } }),
    ]);
  }
}

function toRecord(row: MailAccount): MailAccountRecord {
  return {
    id: row.id,
    householdId: row.householdId,
    holderPersonId: row.holderPersonId,
    provider: row.provider,
    label: row.label,
    providerAccountRef: row.providerAccountRef,
    status: row.status,
    ownerVisible: row.ownerVisible,
    connectedAt: row.connectedAt,
    disconnectedAt: row.disconnectedAt,
  };
}
