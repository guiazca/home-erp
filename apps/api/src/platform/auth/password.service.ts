import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from '../instance/instance.service';
import { revokeUserGrants } from '../oauth/revoke-user-grants';
import { CredentialThrottle } from './credential-throttle';
import { CURRENT_HASH_VERSION, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords';
import { hashResetToken, issueResetToken, lockResetsOf } from './password-reset';
import { generateSessionToken } from './auth.service';
import { auditStamp } from '../../shared/audit-event';

/** Change and recovery of passwords (ADR-0020). */
@Injectable()
export class PasswordService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
    private readonly throttle: CredentialThrottle,
  ) {}

  /** The person changes their own password; every OTHER session ends and this one gets a new token. */
  async change(
    actor: { userId: string; householdId: string; sessionId: string },
    input: { currentPassword: string; newPassword: string },
    ipAddress?: string,
  ): Promise<{ otherSessionsEnded: number; token: string }> {
    this.assertStrongEnough(input.newPassword);
    const attempt = await this.throttle.begin(ipAddress, `password|${actor.userId}`);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new ForbiddenException({ messageCode: 'AUTH_CURRENT_PASSWORD_WRONG' });
    }
    await attempt.succeeded();
    const passwordHash = await hashPassword(input.newPassword);
    return this.prisma.$transaction(async (tx) => {
      // The reset-lock first, as ADR-0032 orders the locks: a reset or withdrawal of this account
      // in another transaction cannot deadlock against this write (L2-01).
      await lockResetsOf(tx, actor.userId);
      // Conditional on the old hash: a change or reset made meanwhile wins.
      const { count } = await tx.user.updateMany({
        where: { id: actor.userId, passwordHash: user.passwordHash },
        data: { passwordHash, hashVersion: CURRENT_HASH_VERSION },
      });
      if (count !== 1) throw new BadRequestException({ messageCode: 'AUTH_PASSWORD_CHANGED_CONCURRENTLY' });
      const ended = await this.afterNewPassword(tx, actor.userId, actor.sessionId);
      // Rotated after a sensitive change (I3): a copy of the old cookie stops working.
      const { token, tokenHash } = generateSessionToken();
      await tx.session.update({ where: { id: actor.sessionId }, data: { tokenHash } });
      await this.audit(tx, actor.householdId, actor.userId, 'password.changed', actor.userId);
      return { otherSessionsEnded: ended, token };
    });
  }

  /**
   * The instance administrator creates a recovery link for a member of their
   * household. Refused for someone who also belongs to another household: the
   * password is theirs everywhere, so this household cannot take it over.
   */
  async issue(actor: { userId: string; householdId: string }, membershipId: string) {
    if (!(await this.instance.isAdmin(actor.userId))) {
      throw new ForbiddenException({ messageCode: 'AUTH_RECOVERY_ADMIN_ONLY' });
    }
    return this.prisma.$transaction(async (tx) => {
      // The same row lock that withdrawing access takes (MembersService.revoke), taken first: the
      // check below and the new link are one step, and a withdrawal waits for the link to commit.
      await tx.$queryRaw`SELECT id FROM core.household_memberships WHERE id = ${membershipId}::uuid AND "householdId" = ${actor.householdId}::uuid FOR UPDATE`;
      const member = await tx.householdMembership.findFirst({
        where: { id: membershipId, householdId: actor.householdId },
      });
      if (!member) throw new NotFoundException({ messageCode: 'AUTH_MEMBER_NOT_FOUND' });
      if (member.userId === actor.userId) {
        throw new BadRequestException({ messageCode: 'AUTH_PASSWORD_USE_PROFILE' });
      }
      if (member.revokedAt) throw new BadRequestException({ messageCode: 'AUTH_ACCESS_REVOKED' });
      // ADR-0035: the instance administrator also holds backup and restore; a link for an OWNER would let
      // one person take over an owner's account and meet both conditions alone.
      if (member.role === 'OWNER') throw new BadRequestException({ messageCode: 'AUTH_RECOVERY_OWNER_REFUSED' });
      // Only active memberships count: a household that already withdrew access no longer shares the password (L2-08).
      if (
        (await tx.householdMembership.count({
          where: { userId: member.userId, householdId: { not: actor.householdId }, revokedAt: null },
        })) > 0
      ) {
        throw new BadRequestException({ messageCode: 'AUTH_RECOVERY_ACCOUNT_SHARED' });
      }
      const { token, expiresAt } = await issueResetToken(tx, {
        userId: member.userId,
        householdId: actor.householdId,
        createdById: actor.userId,
      });
      return { token, expiresAt: expiresAt.toISOString() };
    });
  }

  /** Public. Consumes the link exactly once, sets the password and ends every session. */
  async reset(token: string, newPassword: string, ipAddress?: string): Promise<{ reset: true }> {
    this.assertStrongEnough(newPassword);
    const attempt = await this.throttle.begin(ipAddress, 'reset');
    const tokenHash = hashResetToken(token);
    // Cheap check first: an unknown link costs no password hashing.
    const found = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!found || found.usedAt || found.revokedAt || found.expiresAt <= new Date()) {
      throw new NotFoundException({ messageCode: 'AUTH_RECOVERY_LINK_INVALID' });
    }
    await attempt.succeeded();
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      // Before the link's row: a withdrawal or a new link of the same user waits here, never in the middle.
      await lockResetsOf(tx, found.userId);
      const now = new Date();
      // The conditional update makes the link single use under concurrency.
      const { count } = await tx.passwordResetToken.updateMany({
        where: { id: found.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (count !== 1) throw new NotFoundException({ messageCode: 'AUTH_RECOVERY_LINK_INVALID' });
      await tx.user.update({ where: { id: found.userId }, data: { passwordHash, hashVersion: CURRENT_HASH_VERSION } });
      await this.afterNewPassword(tx, found.userId);
      const householdId =
        found.householdId ??
        (await tx.householdMembership.findFirst({ where: { userId: found.userId }, orderBy: { createdAt: 'asc' } }))?.householdId;
      if (householdId) await this.audit(tx, householdId, found.userId, 'password.reset', found.userId);
    });
    return { reset: true };
  }

  /** Ends the OAuth grants and the sessions (all, or all but one), and cancels every unused recovery link. */
  private async afterNewPassword(tx: Prisma.TransactionClient, userId: string, keepSessionId?: string): Promise<number> {
    const now = new Date();
    await revokeUserGrants(tx, userId, { reason: 'password-changed' });
    const { count } = await tx.session.updateMany({
      where: { userId, revokedAt: null, ...(keepSessionId ? { id: { not: keepSessionId } } : {}) },
      data: { revokedAt: now },
    });
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
    return count;
  }

  private assertStrongEnough(password: string): void {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestException({ messageCode: 'AUTH_PASSWORD_TOO_SHORT', messageParams: { min: MIN_PASSWORD_LENGTH } });
    }
  }

  private audit(tx: Prisma.TransactionClient, householdId: string, actorId: string, action: string, userId: string) {
    return tx.auditEvent.create({
      data: { ...auditStamp(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'User', entityId: userId },
    });
  }
}
