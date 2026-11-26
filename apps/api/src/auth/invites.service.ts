import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from '../instance/instance.service';
import { assertPerson } from '../people/assert-person';
import { newId } from '../shared/id';
import { LoginThrottle } from './login-throttle';

export const DEFAULT_INVITE_DAYS = 7;
export const MAX_INVITE_DAYS = 30;

/** One message for unknown, used, revoked and expired: a token reveals nothing. */
const INVALID = 'Este convite não é válido. Peça um novo a quem o convidou.';

export const hashInvite = (token: string): string => createHash('sha256').update(token).digest('hex');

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
  private readonly throttle = new LoginThrottle();

  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
  ) {}

  async list(actor: { userId: string; householdId: string }) {
    await this.assertAdmin(actor.userId);
    const now = new Date();
    const invites = await this.prisma.householdInvite.findMany({
      where: { householdId: actor.householdId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { person: { select: { id: true, displayName: true } } },
    });
    return invites.map((i) => ({
      id: i.id,
      email: i.email,
      person: i.person,
      expiresAt: i.expiresAt.toISOString(),
      status: i.acceptedAt ? 'ACCEPTED' : i.revokedAt ? 'REVOKED' : i.expiresAt <= now ? 'EXPIRED' : 'PENDING',
    }));
  }

  async create(
    actor: { userId: string; householdId: string },
    input: { email?: string; personId?: string; expiresInDays?: number },
  ) {
    await this.assertAdmin(actor.userId);
    const days = input.expiresInDays ?? DEFAULT_INVITE_DAYS;
    if (!Number.isInteger(days) || days < 1 || days > MAX_INVITE_DAYS) {
      throw new BadRequestException(`A validade é de 1 a ${MAX_INVITE_DAYS} dias.`);
    }
    if (input.personId) {
      await assertPerson(this.prisma, actor.householdId, input.personId);
      const linked = await this.prisma.householdMembership.count({ where: { personId: input.personId } });
      if (linked > 0) throw new BadRequestException('Essa pessoa já tem acesso à aplicação.');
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
      if (count !== 1) throw new NotFoundException('Convite pendente não encontrado.');
      await this.audit(tx, actor.householdId, 'invite.revoked', id, actor.userId);
    });
    return { id };
  }

  /** What the invited person sees before creating an account. Public, rate limited. */
  async preview(token: string, ipAddress?: string) {
    const key = `invite|${ipAddress ?? 'unknown'}`;
    this.reserve(key);
    const invite = await this.prisma.householdInvite.findFirst({
      where: { tokenHash: hashInvite(token), ...usable(new Date()) },
      include: { household: { select: { name: true } }, person: { select: { displayName: true } } },
    });
    if (!invite) throw new NotFoundException(INVALID);
    this.release(key);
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
   * For a known token the attempt stays counted: the caller releases it once
   * the registration shows it was not a failure.
   */
  async assertUsable(token: string, key: string): Promise<void> {
    this.reserve(key);
    const found = await this.prisma.householdInvite.count({ where: { tokenHash: hashInvite(token), ...usable(new Date()) } });
    if (found === 0) throw new NotFoundException(INVALID);
  }

  release(key: string): void {
    this.throttle.release(key);
  }

  /**
   * Counts an attempt before anything is awaited, so that simultaneous requests
   * cannot all pass the check. Throws while an address has too many failures.
   */
  private reserve(key: string): void {
    if (this.throttle.attempt(key) > 0) {
      throw new HttpException('Demasiadas tentativas falhadas. Tente mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }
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
      throw new ForbiddenException('Apenas o administrador da instância pode gerir convites.');
    }
  }

  private audit(tx: Prisma.TransactionClient, householdId: string, action: string, entityId: string, actorId: string) {
    return tx.auditEvent.create({
      data: { id: newId(), householdId, actorType: 'HUMAN', actorId, action, entityType: 'HouseholdInvite', entityId },
    });
  }
}
