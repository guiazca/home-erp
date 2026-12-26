import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { newId } from '../../shared/id';
import { sha256Hex } from '../../shared/hash';
import { auditStamp } from '../../shared/audit-event';

/** A recovery link lasts one hour. */
export const RESET_TTL_MS = 60 * 60_000;

export const hashResetToken = (token: string): string => sha256Hex(token);

/**
 * Serializes every change to one user's recovery links and sessions (issue, use,
 * withdrawal). Taken before any of their rows, so no two of them wait on each
 * other's rows in opposite order (ADR-0032). Held until the transaction commits.
 */
export async function lockResetsOf(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`home-erp:password-reset:${userId}`}))`;
}

/**
 * Creates a single-use recovery token, cancelling the earlier unused ones. Only
 * the hash is stored; the token is returned once. Shared by the administrator
 * screen and the server command line.
 */
export async function issueResetToken(
  tx: Prisma.TransactionClient,
  input: { userId: string; householdId: string | null; createdById: string | null; now?: Date },
): Promise<{ token: string; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + RESET_TTL_MS);
  // One issue at a time for each user, until commit: otherwise two of them cancel
  // only what they can see and both links stay valid. The same lock is taken first
  // by using a link and by withdrawing access, in the same order (ADR-0032).
  await lockResetsOf(tx, input.userId);
  await tx.passwordResetToken.updateMany({
    where: { userId: input.userId, usedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });
  const id = newId();
  await tx.passwordResetToken.create({
    data: {
      id,
      userId: input.userId,
      householdId: input.householdId,
      createdById: input.createdById,
      tokenHash: hashResetToken(token),
      expiresAt,
    },
  });
  if (input.householdId) {
    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: input.householdId,
        actorType: input.createdById ? 'HUMAN' : 'SYSTEM',
        actorId: input.createdById,
        action: 'password.reset_issued',
        entityType: 'User',
        entityId: input.userId,
        reason: input.createdById ? null : 'issued from the server command line',
      },
    });
  }
  return { token, expiresAt };
}
