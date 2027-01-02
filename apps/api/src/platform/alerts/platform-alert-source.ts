import type { AlertCollectContext, AlertDraft, AlertSource } from './alert-source';
import { platformAlertDrafts, SECURITY_ACTIONS, SECURITY_ALERT_DAYS } from './platform-alert-drafts';
import type { PrismaService } from '../prisma/prisma.service';

/** The platform's own app key. It is always on: these alerts belong to the installation, not to an application. */
export const PLATFORM_APP = 'platform';

const DAY_MS = 86_400_000;
/** A session a person opened in a browser: not an API credential, not an OAuth access token. */
const BROWSER_SESSION = { apiReadOnly: false, oauthGrantId: null, userAgent: { not: null } } as const;

/** The platform's source: account security, new devices, and background tasks that gave up. */
export class PlatformAlertSource implements AlertSource {
  readonly app = PLATFORM_APP;

  constructor(private readonly prisma: Pick<PrismaService, 'auditEvent' | 'householdMembership' | 'session' | 'backgroundJob'>) {}

  async collect({ householdId, now }: AlertCollectContext): Promise<AlertDraft[]> {
    const since = new Date(now.getTime() - SECURITY_ALERT_DAYS * DAY_MS);
    const [events, members, jobs] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: { householdId, occurredAt: { gte: since }, action: { in: [...SECURITY_ACTIONS] } },
        select: { id: true, action: true, actorId: true, entityId: true, occurredAt: true },
      }),
      this.prisma.householdMembership.findMany({ where: { householdId, revokedAt: null }, select: { userId: true } }),
      this.prisma.backgroundJob.findMany({
        where: { householdId, status: 'dead', createdAt: { gte: since } },
        select: { kind: true, createdAt: true },
      }),
    ]);
    const userIds = members.map((m) => m.userId);
    // A token issued by a command on the server has no actor: the account is the one of the credential it created.
    const tokenIds = events.filter((e) => e.actorId === null && e.action === 'api_token.issued').map((e) => e.entityId);
    const [agents, live, tokens] = await Promise.all([
      // One row per browser text, not per session: the sessions are kept for ever.
      userIds.length
        ? this.prisma.session.groupBy({
            by: ['userId', 'userAgent'],
            where: { userId: { in: userIds }, ...BROWSER_SESSION },
            _min: { createdAt: true },
          })
        : [],
      userIds.length
        ? this.prisma.session.findMany({
            where: { userId: { in: userIds }, ...BROWSER_SESSION, createdAt: { gte: since }, revokedAt: null, expiresAt: { gt: now } },
            select: { userId: true, userAgent: true },
          })
        : [],
      tokenIds.length ? this.prisma.session.findMany({ where: { id: { in: tokenIds } }, select: { id: true, userId: true } }) : [],
    ]);
    const tokenUser = new Map(tokens.map((t) => [t.id, t.userId]));
    const member = new Set(userIds);
    return platformAlertDrafts({
      events: events.flatMap((e) => {
        const userId = e.actorId ?? tokenUser.get(e.entityId);
        // Somebody who has left the household is told nothing here.
        return userId && member.has(userId) ? [{ id: e.id, action: e.action, userId, occurredAt: e.occurredAt }] : [];
      }),
      agents: agents.flatMap((a) =>
        a.userAgent && a._min.createdAt ? [{ userId: a.userId, userAgent: a.userAgent, firstAt: a._min.createdAt }] : [],
      ),
      live: live.flatMap((s) => (s.userAgent ? [{ userId: s.userId, userAgent: s.userAgent }] : [])),
      jobs,
      since,
    });
  }
}
