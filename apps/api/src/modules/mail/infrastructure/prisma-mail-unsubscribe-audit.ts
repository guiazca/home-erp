import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { auditStamp } from '../../../platform/audit/audit-event';
import type { MailUnsubscribeAuditEntry, MailUnsubscribeAuditPort } from '../application/mail-unsubscribe.service';

/**
 * Writes a cancellation request to the platform audit table (core.audit_events). Records that a request
 * was made and how, never the sender, the link or the provider message ids (ADR-0055, point 5).
 */
export class PrismaMailUnsubscribeAuditPort implements MailUnsubscribeAuditPort {
  constructor(private readonly prisma: PrismaService) {}

  async recordUnsubscribe(entry: MailUnsubscribeAuditEntry): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: entry.householdId,
        actorType: 'HUMAN',
        actorId: entry.actorUserId,
        action: 'MAIL_SENDER_UNSUBSCRIBE_REQUESTED',
        entityType: 'MailAccount',
        entityId: entry.accountId,
        changedFields: ['unsubscribe'],
        changes: { method: entry.method },
        occurredAt: entry.occurredAt,
      },
    });
  }
}
