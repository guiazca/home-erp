import type { AlertCollectContext, AlertDraft, AlertSource } from '../../../platform/alerts/alert-source';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { mailReconnectDrafts } from './mail-alert-drafts';

/** Mail's source: the accounts whose Gmail authorization has to be given again. */
export class MailAlertSource implements AlertSource {
  readonly app = 'mail';

  constructor(private readonly prisma: Pick<PrismaService, 'mailAccount'>) {}

  async collect({ householdId }: AlertCollectContext): Promise<AlertDraft[]> {
    const rows = await this.prisma.mailAccount.findMany({
      where: { householdId, disconnectedAt: null, status: 'CONNECTED', lastSyncError: 'RECONNECT' },
      select: {
        id: true,
        label: true,
        holder: { select: { membership: { select: { userId: true, revokedAt: true } } } },
      },
    });
    return mailReconnectDrafts(
      rows.map((r) => {
        const membership = r.holder.membership;
        return {
          id: r.id,
          label: r.label,
          titularUserId: membership && membership.revokedAt === null ? membership.userId : null,
        };
      }),
    );
  }
}
