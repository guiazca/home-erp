import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from '../instance/instance.service';
import { canWrite, type AssignableRole } from './access-roles';
import { lockResetsOf } from './password-reset';
import { revokeUserGrants } from '../oauth/revoke-user-grants';
import { auditChanges, auditStamp } from '../../shared/audit-event';

type Actor = { userId: string; householdId: string };

/**
 * Who can reach this household and what they can do (ADR-0020). Only the
 * instance administrator, only for their own household and never on themselves.
 * Withdrawing access marks the MEMBERSHIP: the user, the person and every record
 * stay, and any other household of that user is untouched.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
  ) {}

  async list(actor: Actor) {
    await this.assertAdmin(actor.userId);
    const rows = await this.prisma.householdMembership.findMany({
      where: { householdId: actor.householdId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        userId: true,
        role: true,
        revokedAt: true,
        personId: true,
        user: { select: { displayName: true, email: true } },
      },
    });
    return rows.map((r) => ({
      membershipId: r.id,
      personId: r.personId,
      displayName: r.user.displayName,
      email: r.user.email,
      role: r.role,
      readOnly: !canWrite(r.role),
      revokedAt: r.revokedAt?.toISOString() ?? null,
      isMe: r.userId === actor.userId,
    }));
  }

  async setRole(actor: Actor, membershipId: string, role: AssignableRole) {
    await this.assertAdmin(actor.userId);
    return this.prisma.$transaction(async (tx) => {
      const member = await this.lockTarget(tx, actor, membershipId);
      if (member.role === role) return { membershipId, role, changed: false };
      if (member.role === 'OWNER') await this.assertNotLastOwner(tx, member);
      await tx.householdMembership.update({ where: { id: membershipId }, data: { role } });
      await this.audit(
        tx,
        actor,
        'member.role_changed',
        membershipId,
        `${member.role} → ${role}`,
        ['role'],
        auditChanges(member, { role }, ['role']),
      );
      return { membershipId, role, changed: true };
    });
  }

  /** Withdraws access now: the next request of that user to this household is refused. */
  async revoke(actor: Actor, membershipId: string, reason?: string) {
    await this.assertAdmin(actor.userId);
    return this.prisma.$transaction(async (tx) => {
      const member = await this.lockTarget(tx, actor, membershipId);
      if (member.revokedAt) throw new BadRequestException({ messageCode: 'AUTH_ACCESS_ALREADY_REVOKED' });
      await this.assertNotLastOwner(tx, member);
      await lockResetsOf(tx, member.userId);
      const wasCurrent = (await this.currentMembership(tx, member.userId)) === membershipId;
      await tx.householdMembership.update({
        where: { id: membershipId },
        data: { revokedAt: new Date(), revokedById: actor.userId },
      });
      // Sessions are not tied to a household: end them only if this was the one
      // they were using, so another household of the user is not disturbed.
      // OAuth grants are tied to one: those of this household always end, so that a
      // restored access never brings an old refresh token back.
      await revokeUserGrants(tx, member.userId, { reason: 'membership-ended', householdId: actor.householdId });
      const sessions = wasCurrent ? await this.endSessions(tx, member.userId) : 0;
      // Read-only API credentials are bound to the household they were issued for. They are
      // ended here, not left to the membership check, so that restoring the access does not
      // silently bring an old credential back (senior review L2-07).
      await tx.session.updateMany({
        where: { userId: member.userId, apiReadOnly: true, apiHouseholdId: actor.householdId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      // A recovery link issued here must not outlive the access.
      await tx.passwordResetToken.updateMany({
        where: { userId: member.userId, householdId: actor.householdId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit(
        tx,
        actor,
        'member.access_revoked',
        membershipId,
        reason?.trim() || null,
        ['revokedAt'],
        auditChanges({ access: true }, { access: false }, ['access']),
      );
      return { membershipId, sessionsEnded: sessions };
    });
  }

  async restore(actor: Actor, membershipId: string) {
    await this.assertAdmin(actor.userId);
    return this.prisma.$transaction(async (tx) => {
      const member = await this.lockTarget(tx, actor, membershipId);
      if (!member.revokedAt) throw new BadRequestException({ messageCode: 'AUTH_ACCESS_ALREADY_GRANTED' });
      await tx.householdMembership.update({ where: { id: membershipId }, data: { revokedAt: null, revokedById: null } });
      // If this becomes the household in use, open sessions must not move silently.
      if ((await this.currentMembership(tx, member.userId)) === membershipId) await this.endSessions(tx, member.userId);
      await this.audit(
        tx,
        actor,
        'member.access_restored',
        membershipId,
        null,
        ['revokedAt'],
        auditChanges({ access: false }, { access: true }, ['access']),
      );
      return { membershipId };
    });
  }

  /** A member of the actor's household other than the actor and the instance administrator. */
  private async lockTarget(tx: Prisma.TransactionClient, actor: Actor, membershipId: string) {
    await tx.$queryRaw`SELECT id FROM core.household_memberships WHERE id = ${membershipId}::uuid AND "householdId" = ${actor.householdId}::uuid FOR UPDATE`;
    const member = await tx.householdMembership.findFirst({ where: { id: membershipId, householdId: actor.householdId } });
    if (!member) throw new NotFoundException({ messageCode: 'AUTH_MEMBER_NOT_FOUND' });
    if (member.userId === actor.userId || (await this.instance.isAdmin(member.userId))) {
      throw new BadRequestException({ messageCode: 'AUTH_INSTANCE_ADMIN_ACCESS_LOCKED' });
    }
    return member;
  }

  /**
   * D-03 (owner decision, 25/12): a household keeps at least one active OWNER. Called before an
   * OWNER is demoted or withdrawn. The household row is locked first, so two concurrent demotions
   * of different OWNERs cannot both count the other one as remaining. Only the household's own
   * memberships count. Migrating existing data to check this invariant is NOT done here.
   */
  private async assertNotLastOwner(tx: Prisma.TransactionClient, member: { householdId: string; role: string; revokedAt: Date | null }) {
    if (member.role !== 'OWNER' || member.revokedAt) return;
    await tx.$queryRaw`SELECT id FROM core.households WHERE id = ${member.householdId}::uuid FOR UPDATE`;
    const owners = await tx.householdMembership.count({ where: { householdId: member.householdId, role: 'OWNER', revokedAt: null } });
    if (owners <= 1) throw new BadRequestException({ messageCode: 'AUTH_LAST_OWNER' });
  }

  private async currentMembership(tx: Prisma.TransactionClient, userId: string): Promise<string | undefined> {
    const first = await tx.householdMembership.findFirst({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return first?.id;
  }

  private async endSessions(tx: Prisma.TransactionClient, userId: string): Promise<number> {
    await revokeUserGrants(tx, userId, { reason: 'sessions-revoked' });
    const { count } = await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    return count;
  }

  private async assertAdmin(userId: string) {
    if (!(await this.instance.isAdmin(userId))) {
      throw new ForbiddenException({ messageCode: 'AUTH_ACCESS_ADMIN_ONLY' });
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    actor: Actor,
    action: string,
    entityId: string,
    reason: string | null,
    changedFields: string[],
    changes: Prisma.InputJsonObject,
  ) {
    return tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: actor.householdId,
        actorType: 'HUMAN',
        actorId: actor.userId,
        action,
        entityType: 'HouseholdMembership',
        entityId,
        reason,
        changedFields,
        changes,
      },
    });
  }
}
