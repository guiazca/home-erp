import type { AlertCollectContext, AlertDraft, AlertSource } from './alert-source';
import { platformAlertDrafts, SECURITY_ALERT_DAYS, deviceKey } from './platform-alert-drafts';
import type { PrismaService } from '../prisma/prisma.service';

/** The platform's own app key. It is always on: these alerts belong to the installation, not to an application. */
export const PLATFORM_APP = 'platform';

const DAY_MS = 86_400_000;

/** The platform's source: account security, new devices, and background tasks that gave up. */
export class PlatformAlertSource implements AlertSource {
  readonly app = PLATFORM_APP;

  constructor(private readonly prisma: Pick<PrismaService, 'auditEvent' | 'householdMembership' | 'session' | 'backgroundJob'>) {}

  async collect({ householdId, now }: AlertCollectContext): Promise<AlertDraft[]> {
    const since = new Date(now.getTime() - SECURITY_ALERT_DAYS * DAY_MS);
    const [events, members, jobs] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: {
          householdId,
          occurredAt: { gte: since },
          actorId: { not: null },
          action: { in: ['password.changed', 'password.reset', 'api_token.issued', 'oauth.granted'] },
        },
        select: { id: true, action: true, actorId: true, occurredAt: true },
      }),
      this.prisma.householdMembership.findMany({
        where: { householdId, revokedAt: null },
        select: { userId: true },
      }),
      this.prisma.backgroundJob.findMany({
        where: { householdId, status: 'dead', createdAt: { gte: since } },
        select: { id: true, kind: true },
      }),
    ]);
    const userIds = members.map((m) => m.userId);
    const [recent, older] = userIds.length
      ? await Promise.all([
          this.prisma.session.findMany({
            where: { userId: { in: userIds }, createdAt: { gte: since }, revokedAt: null, userAgent: { not: null } },
            select: { id: true, userId: true, userAgent: true, createdAt: true },
          }),
          this.prisma.session.findMany({
            where: { userId: { in: userIds }, createdAt: { lt: since }, userAgent: { not: null } },
            select: { userId: true, userAgent: true },
          }),
        ])
      : [[], []];
    return platformAlertDrafts({
      events: events.map((e) => ({ ...e, actorId: e.actorId as string })),
      sessions: recent.map((s) => ({ ...s, userAgent: s.userAgent as string })),
      seenBefore: new Set(older.map((s) => deviceKey(s.userId, s.userAgent as string))),
      jobs,
    });
  }
}
