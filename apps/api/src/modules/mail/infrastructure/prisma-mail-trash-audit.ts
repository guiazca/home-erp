import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { auditStamp } from '../../../platform/audit/audit-event';
import type { MailTrashAuditEntry, MailTrashAuditPort } from '../application/mail-cleanup.service';

/**
 * Writes a trash move to the platform audit table (core.audit_events). Stores the count only: no
 * sender, subject or provider message id reaches the audit (ADR-0055, point 5).
 */
export class PrismaMailTrashAuditPort implements MailTrashAuditPort {
  constructor(private readonly prisma: PrismaService) {}

  async recordTrash(entry: MailTrashAuditEntry): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: entry.householdId,
        actorType: entry.byBlock ? 'RULE' : 'HUMAN',
        actorId: entry.actorUserId,
        action: 'MAIL_MESSAGES_TRASHED',
        entityType: 'MailAccount',
        entityId: entry.accountId,
        changedFields: ['messages'],
        changes: { trashedCount: entry.trashedCount },
        occurredAt: entry.occurredAt,
      },
    });
  }
}
