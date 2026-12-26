import type { Prisma } from '@prisma/client';
import { auditStamp } from '../../shared/audit-event';

/**
 * Ends every OAuth grant of a user, or only those of one household (ADR-0051 §7). Closing
 * the access session is not enough: the refresh token would go on issuing new ones.
 *
 * Call it before closing the sessions. The order is codes, grants, sessions, the one the
 * token endpoint takes: an exchange or a refresh already under way commits first and what
 * it created is ended here, and a later one finds the code spent or the grant revoked.
 */
export async function revokeUserGrants(
  tx: Prisma.TransactionClient,
  userId: string,
  options: { reason: string; householdId?: string },
): Promise<number> {
  const now = new Date();
  const scope = { userId, ...(options.householdId ? { householdId: options.householdId } : {}) };
  // An approved code not exchanged yet would open a new grant after the revocation.
  await tx.oAuthCode.updateMany({ where: { ...scope, usedAt: null }, data: { usedAt: now } });
  const ended = await tx.oAuthGrant.updateManyAndReturn({
    where: { ...scope, revokedAt: null },
    data: { revokedAt: now },
    select: { id: true, householdId: true },
  });
  if (ended.length > 0) {
    // With the whole user in scope the caller closes every session. For one household it may
    // not, and an access token still valid would work again if the access were restored.
    if (options.householdId) {
      await tx.session.updateMany({
        where: { oauthGrantId: { in: ended.map((grant) => grant.id) }, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    await tx.auditEvent.createMany({
      data: ended.map((grant) => ({
        ...auditStamp(),
        householdId: grant.householdId,
        actorType: 'SYSTEM' as const,
        action: 'oauth.revoked',
        entityType: 'OAuthGrant',
        entityId: grant.id,
        reason: `OAuth grant revoked: ${options.reason}.`,
      })),
    });
  }
  return ended.length;
}
