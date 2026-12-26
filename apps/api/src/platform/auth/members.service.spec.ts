import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { MembersService } from './members.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { InstanceService } from '../instance/instance.service';

/*
 * Who can reach a household (ADR-0020). The stand-in database keeps the memberships in
 * memory and honours the household filter of the lookups, so a member of another
 * household is never found, and the "household in use" of a user is read from the
 * state the write left behind.
 */

const H1 = 'h1';
const H2 = 'h2';
const ADMIN = 'admin-1';

type Member = {
  id: string;
  householdId: string;
  userId: string;
  role: string;
  revokedAt: Date | null;
  createdAt: Date;
  personId: string | null;
  user: { displayName: string; email: string };
};

const member = (over: Partial<Member> & Pick<Member, 'id' | 'userId' | 'householdId'>): Member => ({
  role: 'MEMBER',
  revokedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  personId: null,
  user: { displayName: over.userId, email: `${over.userId}@example.test` },
  ...over,
});

function build(opts: { members: Member[]; admins?: string[]; activeSessions?: number }) {
  const rows = opts.members;
  const admins = new Set(opts.admins ?? [ADMIN]);
  type Where = { id?: string; householdId?: string; userId?: string; revokedAt?: null };
  const tx = {
    oAuthCode: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    oAuthGrant: { updateManyAndReturn: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn(() => Promise.resolve([])),
    $executeRaw: vi.fn(() => Promise.resolve(0)),
    householdMembership: {
      findFirst: vi.fn((args: { where: Where }) => {
        const where = args.where;
        if (where.id !== undefined) {
          // Copies, as Prisma returns: a later update must not change what the caller already holds.
          const found = rows.find((m) => m.id === where.id && (where.householdId === undefined || m.householdId === where.householdId));
          return Promise.resolve(found ? { ...found } : null);
        }
        // The user's current membership: the earliest one still active, in any household.
        const active = rows
          .filter((m) => m.userId === where.userId && m.revokedAt === null)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        return Promise.resolve(active[0] ? { ...active[0] } : null);
      }),
      count: vi.fn((args: { where: { householdId: string; role?: string; revokedAt?: null } }) =>
        Promise.resolve(
          rows.filter(
            (m) =>
              m.householdId === args.where.householdId &&
              (args.where.role === undefined || m.role === args.where.role) &&
              (args.where.revokedAt === undefined || m.revokedAt === null),
          ).length,
        ),
      ),
      update: vi.fn((args: { where: { id: string }; data: Partial<Member> }) => {
        const m = rows.find((x) => x.id === args.where.id)!;
        Object.assign(m, args.data);
        return Promise.resolve(m);
      }),
    },
    session: {
      updateMany: vi.fn((_a: { where: Where; data: Record<string, unknown> }) => Promise.resolve({ count: opts.activeSessions ?? 2 })),
    },
    passwordResetToken: { updateMany: vi.fn((_a: { where: Where; data: Record<string, unknown> }) => Promise.resolve({ count: 0 })) },
    auditEvent: { create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve({})) },
  };
  const prisma = {
    householdMembership: {
      findMany: vi.fn((args: { where: { householdId: string } }) =>
        Promise.resolve(rows.filter((m) => m.householdId === args.where.householdId)),
      ),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const instance = { isAdmin: vi.fn((userId: string) => Promise.resolve(admins.has(userId))) };
  const service = new MembersService(prisma as unknown as PrismaService, instance as unknown as InstanceService);
  return { service, prisma, tx, instance };
}

const actor = { userId: ADMIN, householdId: H1 };

const adminMember = member({ id: 'm-admin', userId: ADMIN, householdId: H1, role: 'OWNER' });

describe('MembersService: only the instance administrator, only for their household', () => {
  it('refuses every operation to a user who is not the instance administrator, before reading anything', async () => {
    const { service, prisma, tx } = build({ members: [adminMember], admins: [] });
    const notAdmin = { userId: 'someone', householdId: H1 };

    await expect(service.list(notAdmin)).rejects.toMatchObject({ response: { messageCode: 'AUTH_ACCESS_ADMIN_ONLY' } });
    await expect(service.setRole(notAdmin, 'm-admin', 'VIEWER')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.revoke(notAdmin, 'm-admin')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.restore(notAdmin, 'm-admin')).rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.householdMembership.findMany).not.toHaveBeenCalled();
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});

describe('MembersService.list', () => {
  it('lists only this household, flags read-only roles and marks the caller', async () => {
    const { service } = build({
      members: [
        adminMember,
        member({ id: 'm-viewer', userId: 'v', householdId: H1, role: 'VIEWER' }),
        member({ id: 'm-other', userId: 'x', householdId: H2, role: 'MEMBER' }),
      ],
    });

    const rows = await service.list(actor);

    expect(rows.map((r) => r.membershipId)).toEqual(['m-admin', 'm-viewer']);
    expect(rows.find((r) => r.membershipId === 'm-viewer')).toMatchObject({ role: 'VIEWER', readOnly: true, isMe: false });
    expect(rows.find((r) => r.membershipId === 'm-admin')).toMatchObject({ role: 'OWNER', readOnly: false, isMe: true });
  });

  it('exposes only name, email and role, never the password or the session', async () => {
    const { service } = build({ members: [adminMember] });

    const [row] = await service.list(actor);

    expect(Object.keys(row!).sort()).toEqual(
      ['displayName', 'email', 'isMe', 'membershipId', 'personId', 'readOnly', 'revokedAt', 'role'].sort(),
    );
  });
});

describe('MembersService: the last OWNER of a household (D-03, owner decision 25/12)', () => {
  // Fresh objects per test: the stand-in database writes into the rows it is given.
  const lastOwner = () => member({ id: 'm-owner', userId: 'u-owner', householdId: H1, role: 'OWNER' });
  // The administrator here is a plain MEMBER, so the OWNER below is the only one of the household.
  const adminAsMember = () => member({ id: 'm-admin', userId: ADMIN, householdId: H1, role: 'MEMBER' });

  it('refuses to demote the only OWNER of a household, and changes nothing', async () => {
    const { service, tx } = build({ members: [adminAsMember(), lastOwner()] });
    await expect(service.setRole(actor, 'm-owner', 'MEMBER')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_LAST_OWNER' },
    });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('refuses to revoke the only OWNER of a household, and ends no session', async () => {
    const { service, tx } = build({ members: [adminAsMember(), lastOwner()] });
    await expect(service.revoke(actor, 'm-owner', 'saiu')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_LAST_OWNER' },
    });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
    expect(tx.session.updateMany).not.toHaveBeenCalled();
  });

  it('allows demoting an OWNER while another active OWNER remains', async () => {
    const other = member({ id: 'm-owner-2', userId: 'u-owner-2', householdId: H1, role: 'OWNER' });
    const { service } = build({ members: [adminAsMember(), lastOwner(), other] });
    await expect(service.setRole(actor, 'm-owner', 'MEMBER')).resolves.toMatchObject({ changed: true });
  });

  it('does not count an OWNER of another household, nor a revoked one, as a remaining OWNER', async () => {
    const otherHouseholdOwner = member({ id: 'm-x', userId: 'u-x', householdId: H2, role: 'OWNER' });
    const revokedOwner = member({ id: 'm-r', userId: 'u-r', householdId: H1, role: 'OWNER', revokedAt: new Date() });
    const { service } = build({ members: [adminAsMember(), lastOwner(), otherHouseholdOwner, revokedOwner] });
    await expect(service.setRole(actor, 'm-owner', 'VIEWER')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_LAST_OWNER' },
    });
  });
});

describe('MembersService.setRole', () => {
  it('changes the role of a member of this household and audits the change', async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1, role: 'MEMBER' });
    const { service, tx } = build({ members: [adminMember, target] });

    const out = await service.setRole(actor, 'm-1', 'VIEWER');

    expect(out).toEqual({ membershipId: 'm-1', role: 'VIEWER', changed: true });
    expect(tx.householdMembership.update).toHaveBeenCalledWith({ where: { id: 'm-1' }, data: { role: 'VIEWER' } });
    expect(tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: H1,
      action: 'member.role_changed',
      entityId: 'm-1',
      reason: 'MEMBER → VIEWER',
    });
  });

  it('does nothing when the role is already the one asked for', async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1, role: 'VIEWER' });
    const { service, tx } = build({ members: [adminMember, target] });

    expect(await service.setRole(actor, 'm-1', 'VIEWER')).toEqual({ membershipId: 'm-1', role: 'VIEWER', changed: false });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('cannot reach a membership of another household: it is simply not found', async () => {
    const foreign = member({ id: 'm-foreign', userId: 'u9', householdId: H2 });
    const { service, tx } = build({ members: [adminMember, foreign] });

    await expect(service.setRole(actor, 'm-foreign', 'VIEWER')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_MEMBER_NOT_FOUND' },
    });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
  });

  it("never changes the administrator's own membership", async () => {
    const { service, tx } = build({ members: [adminMember] });

    await expect(service.setRole(actor, 'm-admin', 'VIEWER')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
  });

  it('never changes another instance administrator, even in this household', async () => {
    const otherAdmin = member({ id: 'm-admin-2', userId: 'admin-2', householdId: H1, role: 'MEMBER' });
    const { service, tx } = build({ members: [adminMember, otherAdmin], admins: [ADMIN, 'admin-2'] });

    await expect(service.setRole(actor, 'm-admin-2', 'VIEWER')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INSTANCE_ADMIN_ACCESS_LOCKED' },
    });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
  });
});

describe('MembersService.revoke', () => {
  it('withdraws the membership and ends the sessions when it is the household in use', async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1 });
    const { service, tx } = build({ members: [adminMember, target], activeSessions: 3 });

    const out = await service.revoke(actor, 'm-1', 'saiu da casa');

    expect(out).toEqual({ membershipId: 'm-1', sessionsEnded: 3 });
    expect(tx.householdMembership.update.mock.calls[0]![0]).toMatchObject({
      where: { id: 'm-1' },
      data: { revokedAt: expect.any(Date), revokedById: ADMIN },
    });
    expect(tx.session.updateMany).toHaveBeenCalledWith({ where: { userId: 'u1', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it("keeps the sessions of the user's other household when this membership was not the one in use", async () => {
    // The user joined H2 first, so H2 is the household in use: revoking the H1 access must not disturb it.
    const inUse = member({ id: 'm-h2', userId: 'u1', householdId: H2, createdAt: new Date('2025-01-01T00:00:00Z') });
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1, createdAt: new Date('2026-01-01T00:00:00Z') });
    const { service, tx } = build({ members: [adminMember, inUse, target] });

    const out = await service.revoke(actor, 'm-1');

    expect(out.sessionsEnded).toBe(0);
    expect(tx.session.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1', revokedAt: null } }));
  });

  it('ends the read-only API credentials issued for this household, so restoring access cannot revive them (L2-07)', async () => {
    const inUse = member({ id: 'm-h2', userId: 'u1', householdId: H2, createdAt: new Date('2025-01-01T00:00:00Z') });
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1, createdAt: new Date('2026-01-01T00:00:00Z') });
    const { service, tx } = build({ members: [adminMember, inUse, target] });

    await service.revoke(actor, 'm-1');

    expect(tx.session.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', apiReadOnly: true, apiHouseholdId: H1, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("withdraws the recovery links of this household only, so another household's stay usable", async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1 });
    const { service, tx } = build({ members: [adminMember, target] });

    await service.revoke(actor, 'm-1');

    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', householdId: H1, usedAt: null, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('refuses to revoke a membership that is already revoked', async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1, revokedAt: new Date('2026-02-01T00:00:00Z') });
    const { service, tx } = build({ members: [adminMember, target] });

    await expect(service.revoke(actor, 'm-1')).rejects.toMatchObject({ response: { messageCode: 'AUTH_ACCESS_ALREADY_REVOKED' } });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
    expect(tx.session.updateMany).not.toHaveBeenCalled();
  });

  it('records the trimmed reason, and none when it is blank', async () => {
    const a = build({ members: [adminMember, member({ id: 'm-1', userId: 'u1', householdId: H1 })] });
    await a.service.revoke(actor, 'm-1', '  fim do contrato  ');
    expect(a.tx.auditEvent.create.mock.calls[0]![0].data.reason).toBe('fim do contrato');

    const b = build({ members: [adminMember, member({ id: 'm-1', userId: 'u1', householdId: H1 })] });
    await b.service.revoke(actor, 'm-1', '   ');
    expect(b.tx.auditEvent.create.mock.calls[0]![0].data.reason).toBeNull();
  });

  it('cannot revoke a member of another household', async () => {
    const foreign = member({ id: 'm-foreign', userId: 'u9', householdId: H2 });
    const { service, tx } = build({ members: [adminMember, foreign] });

    await expect(service.revoke(actor, 'm-foreign')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
  });
});

describe('MembersService.restore', () => {
  it('restores a revoked membership and ends the sessions when it becomes the household in use', async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1, revokedAt: new Date('2026-02-01T00:00:00Z') });
    const { service, tx } = build({ members: [adminMember, target] });

    expect(await service.restore(actor, 'm-1')).toEqual({ membershipId: 'm-1' });
    expect(tx.householdMembership.update).toHaveBeenCalledWith({ where: { id: 'm-1' }, data: { revokedAt: null, revokedById: null } });
    expect(tx.session.updateMany).toHaveBeenCalledWith({ where: { userId: 'u1', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it('leaves the sessions alone when the restored membership is not the one in use', async () => {
    const inUse = member({ id: 'm-h2', userId: 'u1', householdId: H2, createdAt: new Date('2025-01-01T00:00:00Z') });
    const target = member({
      id: 'm-1',
      userId: 'u1',
      householdId: H1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      revokedAt: new Date('2026-02-01T00:00:00Z'),
    });
    const { service, tx } = build({ members: [adminMember, inUse, target] });

    await service.restore(actor, 'm-1');

    expect(tx.session.updateMany).not.toHaveBeenCalled();
  });

  it('refuses to restore a membership that is not revoked', async () => {
    const target = member({ id: 'm-1', userId: 'u1', householdId: H1 });
    const { service, tx } = build({ members: [adminMember, target] });

    await expect(service.restore(actor, 'm-1')).rejects.toMatchObject({ response: { messageCode: 'AUTH_ACCESS_ALREADY_GRANTED' } });
    expect(tx.householdMembership.update).not.toHaveBeenCalled();
  });
});
