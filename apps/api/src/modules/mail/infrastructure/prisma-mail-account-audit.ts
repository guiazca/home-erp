import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { auditStamp } from '../../../platform/audit/audit-event';
import type { MailAccountAuditEntry, MailAccountAuditPort } from '../application/mail-accounts.ports';

/**
 * Writes mail visibility changes to the platform audit table (core.audit_events).
 * Only field names are stored, never values (AGENTS.md: no sensitive values in logs or records).
 */
export class PrismaMailAccountAuditPort implements MailAccountAuditPort {
  constructor(private readonly prisma: PrismaService) {}

  async recordChange(entry: MailAccountAuditEntry): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: entry.householdId,
        actorType: 'HUMAN',
        actorId: entry.actorUserId,
        action: 'MAIL_ACCOUNT_UPDATED',
        entityType: 'MailAccount',
        entityId: entry.accountId,
        changedFields: entry.changedFields,
        occurredAt: entry.occurredAt,
      },
    });
  }
}
