import type { AssignableRole } from './access-roles';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from '../instance/instance.service';
import { assertPerson } from '../people/assert-person';
import { newId } from '../shared/id';
import { sha256Hex } from '../shared/hash';
import { cursorTake, pageSize, toCursorPage } from '../shared/cursor-page';
import { CredentialThrottle, type Attempt } from './credential-throttle';

export const DEFAULT_INVITE_DAYS = 7;
export const MAX_INVITE_DAYS = 30;

/** One message for unknown, used, revoked and expired: a token reveals nothing. */
const INVALID = 'Este convite não é válido. Peça um novo a quem o convidou.';

export const hashInvite = (token: string): string => sha256Hex(token);

const usable = (now: Date) => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: now } });

export interface ClaimedInvite {
  id: string;
  householdId: string;
  personId: string | null;
  role: string;
}

/**
 * Optional invitations (issue #7): single use, with expiry, created by the
 * instance administrator for the household the administrator belongs to.
 * Public registration can stay closed. The token exists only in the creation
 * response; the database keeps its hash.
 */
@Injectable()
export class InvitesService {

  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
    private readonly throttle: CredentialThrottle,
  ) {}

  /** Invitations of the household, newest first, one page at a time (DE-12). */
  async list(actor: { userId: string; householdId: string }, filters: { limit?: number; cursor?: string } = {}) {
    await this.assertAdmin(actor.userId);
    const now = new Date();
    const limit = pageSize(filters.limit);
    // The cursor only marks a position: it must be an invitation of this household.
    if (filters.cursor) {
      const owned = await this.prisma.householdInvite.findFirst({
        where: { householdId: actor.householdId, id: filters.cursor },
        select: { id: true },
      });
      if (!owned) return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.householdInvite.findMany({
      where: { householdId: actor.householdId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { person: { select: { id: true, displayName: true } } },
      ...cursorTake(limit, filters.cursor),
    });
    const page = toCursorPage(rows, limit);
    return {
      items: page.items.map((i) => ({
        id: i.id,
        email: i.email,
        person: i.person,
        expiresAt: i.expiresAt.toISOString(),
        status: i.acceptedAt ? 'ACCEPTED' : i.revokedAt ? 'REVOKED' : i.expiresAt <= now ? 'EXPIRED' : 'PENDING',
        role: i.role,
      })),
      nextCursor: page.nextCursor,
    };
  }

  async create(
    actor: { userId: string; householdId: string },
    input: { email?: string; personId?: string; expiresInDays?: number; role?: AssignableRole },
  ) {
    await this.assertAdmin(actor.userId);
    const days = input.expiresInDays ?? DEFAULT_INVITE_DAYS;
    if (!Number.isInteger(days) || days < 1 || days > MAX_INVITE_DAYS) {
      throw new BadRequestException({ message: `A validade é de 1 a ${MAX_INVITE_DAYS} dias.`, messageCode: 'AUTH_INVITE_VALIDITY_RANGE', messageParams: { days: MAX_INVITE_DAYS } });
    }
    if (input.personId) {
      await assertPerson(this.prisma, actor.householdId, input.personId);
      const linked = await this.prisma.householdMembership.findFirst({
        where: { personId: input.personId },
        select: { revokedAt: true },
      });
      if (linked) {
        throw new BadRequestException(
          linked.revokedAt ? 'O acesso dessa pessoa foi retirado: restaure-o em vez de a convidar de novo.' : 'Essa pessoa já tem acesso à aplicação.',
        );
      }
    }
    const token = randomBytes(32).toString('base64url');
    const id = newId();
    const expiresAt = new Date(Date.now() + days * 86_400_000);
    await this.prisma.$transaction(async (tx) => {
      await tx.householdInvite.create({
        data: {
          id,
          householdId: actor.householdId,
          tokenHash: hashInvite(token),
          personId: input.personId,
          email: input.email?.trim().toLowerCase() || null,
          role: input.role ?? 'MEMBER',
          createdById: actor.userId,
          expiresAt,
        },
      });
      await this.audit(tx, actor.householdId, 'invite.created', id, actor.userId);
    });
    return { id, token, expiresAt: expiresAt.toISOString() };
  }

  async revoke(actor: { userId: string; householdId: string }, id: string) {
    await this.assertAdmin(actor.userId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.householdInvite.updateMany({
        where: { id, householdId: actor.householdId, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (count !== 1) throw new NotFoundException({ message: 'Convite pendente não encontrado.', messageCode: 'AUTH_INVITE_NOT_FOUND' });
      await this.audit(tx, actor.householdId, 'invite.revoked', id, actor.userId);
    });
    return { id };
  }

  /** What the invited person sees before creating an account. Public, rate limited. */
  async preview(token: string, ipAddress?: string) {
    const attempt = await this.throttle.begin(ipAddress, 'invite');
    const invite = await this.prisma.householdInvite.findFirst({
      where: { tokenHash: hashInvite(token), ...usable(new Date()) },
      include: { household: { select: { name: true } }, person: { select: { displayName: true } } },
    });
    if (!invite) throw new NotFoundException(INVALID);
    await attempt.succeeded();
    return {
      householdName: invite.household.name,
      personName: invite.person?.displayName ?? null,
      email: invite.email,
      expiresAt: invite.expiresAt.toISOString(),
    };
  }

  /**
   * Cheap check before the password is hashed: an unknown token costs no Argon2
   * and counts against the address. The binding claim happens in the registration.
   *
   * For a known token the attempt stays counted: the caller settles it once the
   * registration shows whether it was a failure.
   */
  async assertUsable(token: string, ipAddress?: string): Promise<Attempt> {
    const attempt = await this.throttle.begin(ipAddress, 'invite');
    const found = await this.prisma.householdInvite.count({ where: { tokenHash: hashInvite(token), ...usable(new Date()) } });
    if (found === 0) throw new NotFoundException(INVALID);
    return attempt;
  }

  /**
   * Consumes the invitation inside the registration transaction. The
   * conditional update makes it single use even under concurrent requests.
   */
  async claim(tx: Prisma.TransactionClient, token: string, email: string, userId: string): Promise<ClaimedInvite> {
    const now = new Date();
    const tokenHash = hashInvite(token);
    const invite = await tx.householdInvite.findFirst({ where: { tokenHash, ...usable(now) } });
    if (!invite || (invite.email !== null && invite.email !== email)) throw new NotFoundException(INVALID);
    const { count } = await tx.householdInvite.updateMany({
      where: { id: invite.id, ...usable(now) },
      data: { acceptedAt: now, acceptedById: userId },
    });
    if (count !== 1) throw new NotFoundException(INVALID);
    await this.audit(tx, invite.householdId, 'invite.accepted', invite.id, userId);
    return { id: invite.id, householdId: invite.householdId, personId: invite.personId, role: invite.role };
  }

  private async assertAdmin(userId: string) {
    if (!(await this.instance.isAdmin(userId))) {
      throw new ForbiddenException({ message: 'Apenas o administrador da instância pode gerir convites.', messageCode: 'AUTH_INVITES_ADMIN_ONLY' });
    }
  }

  private audit(tx: Prisma.TransactionClient, householdId: string, action: string, entityId: string, actorId: string) {
    return tx.auditEvent.create({
      data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'HouseholdInvite', entityId },
    });
  }
}
