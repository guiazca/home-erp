import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_INVITE_DAYS, InvitesService, MAX_INVITE_DAYS, hashInvite } from './invites.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { InstanceService } from '../instance/instance.service';
import type { CredentialThrottle } from './credential-throttle';

/*
 * Invitations (issue #7). The token exists only in the creation response: the database
 * keeps its hash. The stand-in database honours the household filters of each lookup.
 */

const H1 = 'h1';
const ADMIN = 'admin-1';
const actor = { userId: ADMIN, householdId: H1 };
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

type Invite = {
  id: string;
  householdId: string;
  tokenHash: string;
  email: string | null;
  personId: string | null;
  role: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  person: { id: string; displayName: string } | null;
  household: { name: string };
};

const invite = (over: Partial<Invite> = {}): Invite => ({
  id: 'inv-1',
  householdId: H1,
  tokenHash: sha256('tok-1'),
  email: null,
  personId: null,
  role: 'MEMBER',
  expiresAt: new Date(Date.now() + 86_400_000 * 3),
  acceptedAt: null,
  revokedAt: null,
  createdAt: new Date('2026-12-01T00:00:00Z'),
  person: null,
  household: { name: 'Casa Silva' },
  ...over,
});

/** The `usable` clause of the code: not accepted, not revoked, not expired. */
const isUsable = (i: Invite, now = new Date()) => i.acceptedAt === null && i.revokedAt === null && i.expiresAt.getTime() > now.getTime();

function build(opts: {
  invites?: Invite[];
  admins?: string[];
  people?: Array<{ id: string; householdId: string; isActive: boolean }>;
  memberships?: Array<{ personId: string; revokedAt: Date | null }>;
}) {
  const invites = opts.invites ?? [];
  const people = opts.people ?? [];
  const memberships = opts.memberships ?? [];
  const admins = new Set(opts.admins ?? [ADMIN]);
  const tx = {
    householdInvite: {
      findFirst: vi.fn(
        (args: {
          where: { tokenHash?: string; householdId?: string; id?: string; acceptedAt?: null; revokedAt?: null; expiresAt?: unknown };
        }) => {
          const w = args.where;
          const found = invites.find(
            (i) =>
              (w.tokenHash === undefined || i.tokenHash === w.tokenHash) &&
              (w.householdId === undefined || i.householdId === w.householdId) &&
              (w.id === undefined || i.id === w.id) &&
              (w.expiresAt === undefined || isUsable(i)),
          );
          return Promise.resolve(found ? { ...found } : null);
        },
      ),
      create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve({})),
      updateMany: vi.fn((_a: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise.resolve({ count: 1 })),
    },
    auditEvent: { create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve({})) },
  };
  const prisma = {
    householdInvite: {
      findFirst: tx.householdInvite.findFirst,
      findMany: vi.fn((args: { where: { householdId: string } }) =>
        Promise.resolve(invites.filter((i) => i.householdId === args.where.householdId)),
      ),
      count: vi.fn((args: { where: { tokenHash: string; expiresAt?: unknown } }) =>
        Promise.resolve(
          invites.filter((i) => i.tokenHash === args.where.tokenHash && (args.where.expiresAt === undefined || isUsable(i))).length,
        ),
      ),
    },
    person: {
      findFirst: vi.fn((args: { where: { id: string; householdId: string } }) => {
        const p = people.find((x) => x.id === args.where.id && x.householdId === args.where.householdId);
        return Promise.resolve(p ? { isActive: p.isActive } : null);
      }),
    },
    householdMembership: {
      findFirst: vi.fn((args: { where: { personId: string } }) => {
        const m = memberships.find((x) => x.personId === args.where.personId);
        return Promise.resolve(m ? { revokedAt: m.revokedAt } : null);
      }),
    },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const instance = { isAdmin: vi.fn((userId: string) => Promise.resolve(admins.has(userId))) };
  const attempt = { succeeded: vi.fn(() => Promise.resolve()), cancelled: vi.fn(() => Promise.resolve()) };
  const throttle = { begin: vi.fn(() => Promise.resolve(attempt)) };
  const service = new InvitesService(
    prisma as unknown as PrismaService,
    instance as unknown as InstanceService,
    throttle as unknown as CredentialThrottle,
  );
  return { service, prisma, tx, throttle, attempt };
}

describe('InvitesService: only the instance administrator', () => {
  it('refuses every operation to a user who is not the administrator, before touching the database', async () => {
    const { service, tx, prisma } = build({ admins: [] });
    const notAdmin = { userId: 'someone', householdId: H1 };

    await expect(service.list(notAdmin)).rejects.toMatchObject({ response: { messageCode: 'AUTH_INVITES_ADMIN_ONLY' } });
    await expect(service.create(notAdmin, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.revoke(notAdmin, 'inv-1')).rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.householdInvite.findMany).not.toHaveBeenCalled();
    expect(tx.householdInvite.create).not.toHaveBeenCalled();
    expect(tx.householdInvite.updateMany).not.toHaveBeenCalled();
  });
});

describe('InvitesService.list', () => {
  it('shows the status of each invitation, derived from its dates and use', async () => {
    const now = Date.now();
    const { service } = build({
      invites: [
        invite({ id: 'pending', expiresAt: new Date(now + 86_400_000) }),
        invite({ id: 'accepted', acceptedAt: new Date(now - 1000), expiresAt: new Date(now + 86_400_000) }),
        invite({ id: 'revoked', revokedAt: new Date(now - 1000), expiresAt: new Date(now + 86_400_000) }),
        invite({ id: 'expired', expiresAt: new Date(now - 1000) }),
      ],
    });

    const { items } = await service.list(actor);
    const status = Object.fromEntries(items.map((i) => [i.id, i.status]));

    expect(status).toEqual({ pending: 'PENDING', accepted: 'ACCEPTED', revoked: 'REVOKED', expired: 'EXPIRED' });
  });

  it('lists only this household, and never the token hash', async () => {
    const { service } = build({
      invites: [invite({ id: 'mine' }), invite({ id: 'theirs', householdId: 'h2' })],
    });

    const { items } = await service.list(actor);

    expect(items.map((i) => i.id)).toEqual(['mine']);
    expect(Object.keys(items[0]!)).not.toContain('tokenHash');
  });

  it('answers an empty page for a cursor that is not an invitation of this household', async () => {
    const { service } = build({ invites: [invite({ id: 'theirs', householdId: 'h2' })] });

    expect(await service.list(actor, { cursor: 'theirs' })).toEqual({ items: [], nextCursor: null });
  });
});

describe('InvitesService.create', () => {
  it('uses the default validity when none is given, and stores only the hash of the token', async () => {
    const { service, tx } = build({});

    const out = await service.create(actor, {});

    const data = tx.householdInvite.create.mock.calls[0]![0].data;
    expect(data.tokenHash).toBe(hashInvite(out.token));
    expect(data.tokenHash).not.toBe(out.token);
    expect(data.role).toBe('MEMBER');
    expect(data.householdId).toBe(H1);
    const days = (new Date(out.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(DEFAULT_INVITE_DAYS - 0.01);
    expect(days).toBeLessThanOrEqual(DEFAULT_INVITE_DAYS + 0.01);
  });

  it('gives a token of 256 random bits, url-safe, different each time', async () => {
    const { service } = build({});

    const a = await service.create(actor, {});
    const b = await service.create(actor, {});

    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
  });

  it('refuses a validity outside 1 to 30 days, and a fraction of a day', async () => {
    const { service, tx } = build({});

    for (const expiresInDays of [0, -1, MAX_INVITE_DAYS + 1, 1.5]) {
      await expect(service.create(actor, { expiresInDays })).rejects.toMatchObject({
        response: { messageCode: 'AUTH_INVITE_VALIDITY_RANGE' },
      });
    }
    expect(tx.householdInvite.create).not.toHaveBeenCalled();
  });

  it('accepts the limits of the validity range', async () => {
    const { service } = build({});

    await expect(service.create(actor, { expiresInDays: 1 })).resolves.toBeDefined();
    await expect(service.create(actor, { expiresInDays: MAX_INVITE_DAYS })).resolves.toBeDefined();
  });

  it('normalises the email the invitation is bound to: trimmed and in lower case, or none when blank', async () => {
    const { service, tx } = build({});

    await service.create(actor, { email: '  Ana@Example.TEST ' });
    await service.create(actor, { email: '   ' });

    expect(tx.householdInvite.create.mock.calls[0]![0].data.email).toBe('ana@example.test');
    expect(tx.householdInvite.create.mock.calls[1]![0].data.email).toBeNull();
  });

  it('binds the invitation to a person of this household, and refuses one of another household', async () => {
    const { service, tx } = build({ people: [{ id: 'p1', householdId: H1, isActive: true }] });

    await service.create(actor, { personId: 'p1' });
    expect(tx.householdInvite.create.mock.calls[0]![0].data.personId).toBe('p1');

    const other = build({ people: [{ id: 'p9', householdId: 'h2', isActive: true }] });
    await expect(other.service.create(actor, { personId: 'p9' })).rejects.toBeInstanceOf(NotFoundException);
    expect(other.tx.householdInvite.create).not.toHaveBeenCalled();
  });

  it('refuses to bind an invitation to an archived person', async () => {
    const { service, tx } = build({ people: [{ id: 'p1', householdId: H1, isActive: false }] });

    await expect(service.create(actor, { personId: 'p1' })).rejects.toMatchObject({ response: { messageCode: 'PERSON_ARCHIVED' } });
    expect(tx.householdInvite.create).not.toHaveBeenCalled();
  });

  it('refuses a person who already has access, and says so when the access was revoked', async () => {
    const people = [{ id: 'p1', householdId: H1, isActive: true }];

    await expect(
      build({ people, memberships: [{ personId: 'p1', revokedAt: null }] }).service.create(actor, { personId: 'p1' }),
    ).rejects.toMatchObject({
      response: { messageCode: 'AUTH_PERSON_ALREADY_HAS_ACCESS' },
    });
    await expect(
      build({ people, memberships: [{ personId: 'p1', revokedAt: new Date() }] }).service.create(actor, { personId: 'p1' }),
    ).rejects.toMatchObject({ response: { messageCode: 'AUTH_PERSON_ACCESS_REVOKED_RESTORE' } });
  });

  it('audits the creation in the household', async () => {
    const { service, tx } = build({});

    const out = await service.create(actor, {});

    expect(tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: H1,
      action: 'invite.created',
      entityId: out.id,
      actorId: ADMIN,
    });
  });
});

describe('InvitesService.revoke', () => {
  it('revokes a pending invitation of this household and audits it', async () => {
    const { service, tx } = build({});

    expect(await service.revoke(actor, 'inv-1')).toEqual({ id: 'inv-1' });
    expect(tx.householdInvite.updateMany.mock.calls[0]![0].where).toMatchObject({
      id: 'inv-1',
      householdId: H1,
      acceptedAt: null,
      revokedAt: null,
    });
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('invite.revoked');
  });

  it('answers not found for an invitation already used or revoked, and audits nothing', async () => {
    const { service, tx } = build({});
    tx.householdInvite.updateMany.mockImplementationOnce(() => Promise.resolve({ count: 0 }));

    await expect(service.revoke(actor, 'inv-used')).rejects.toMatchObject({ response: { messageCode: 'AUTH_INVITE_NOT_FOUND' } });
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('scopes the revocation to the actor household and to an open invitation (isolation, senior review L2-13)', async () => {
    const { service, tx } = build({});
    tx.householdInvite.updateMany.mockImplementationOnce(() => Promise.resolve({ count: 0 }));

    await expect(service.revoke(actor, 'inv-of-another-household')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INVITE_NOT_FOUND' },
    });
    expect(tx.householdInvite.updateMany).toHaveBeenCalledWith({
      where: { id: 'inv-of-another-household', householdId: H1, acceptedAt: null, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});

describe('InvitesService.preview: public, rate limited, the token is the key', () => {
  it('shows the household and the invitation to the person who holds the token', async () => {
    const { service, throttle, attempt } = build({
      invites: [invite({ email: 'ana@example.test', person: { id: 'p1', displayName: 'Ana' } })],
    });

    const out = await service.preview('tok-1', '10.0.0.1');

    expect(throttle.begin).toHaveBeenCalledWith('10.0.0.1', 'invite');
    expect(attempt.succeeded).toHaveBeenCalled();
    expect(out).toMatchObject({ householdName: 'Casa Silva', personName: 'Ana', email: 'ana@example.test' });
  });

  it('refuses an unknown token without counting it as a success', async () => {
    const { service, attempt } = build({ invites: [invite()] });

    await expect(service.preview('wrong-token')).rejects.toMatchObject({ response: { messageCode: 'AUTH_INVITE_INVALID' } });
    expect(attempt.succeeded).not.toHaveBeenCalled();
  });

  it('refuses a used, revoked or expired token', async () => {
    const used = build({ invites: [invite({ acceptedAt: new Date() })] });
    const revoked = build({ invites: [invite({ revokedAt: new Date() })] });
    const expired = build({ invites: [invite({ expiresAt: new Date(Date.now() - 1) })] });

    for (const { service } of [used, revoked, expired]) {
      await expect(service.preview('tok-1')).rejects.toBeInstanceOf(NotFoundException);
    }
  });
});

describe('InvitesService.assertUsable', () => {
  it('lets a usable token through and returns the attempt to settle later', async () => {
    const { service, attempt } = build({ invites: [invite()] });

    expect(await service.assertUsable('tok-1', '10.0.0.2')).toBe(attempt);
  });

  it('refuses an unknown token before any password is hashed', async () => {
    const { service } = build({ invites: [invite()] });

    await expect(service.assertUsable('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('InvitesService.claim: single use, bound to the email', () => {
  it('consumes the invitation for the user and audits the acceptance', async () => {
    const { service, tx } = build({ invites: [invite({ personId: 'p1', role: 'VIEWER' })] });

    const claimed = await service.claim(tx as never, 'tok-1', 'anyone@example.test', 'user-9');

    expect(claimed).toEqual({ id: 'inv-1', householdId: H1, personId: 'p1', role: 'VIEWER' });
    expect(tx.householdInvite.updateMany.mock.calls[0]![0].where).toMatchObject({ id: 'inv-1', acceptedAt: null, revokedAt: null });
    expect(tx.householdInvite.updateMany.mock.calls[0]![0].data).toMatchObject({ acceptedById: 'user-9' });
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('invite.accepted');
  });

  it('refuses a registration whose email differs from the one the invitation is bound to', async () => {
    const { service, tx } = build({ invites: [invite({ email: 'ana@example.test' })] });

    await expect(service.claim(tx as never, 'tok-1', 'other@example.test', 'user-9')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.householdInvite.updateMany).not.toHaveBeenCalled();
  });

  it('accepts any email for an invitation that is not bound to one', async () => {
    const { service, tx } = build({ invites: [invite({ email: null })] });

    await expect(service.claim(tx as never, 'tok-1', 'whoever@example.test', 'user-9')).resolves.toMatchObject({ id: 'inv-1' });
  });

  it('is single use under a race: if the conditional update claims nothing, the registration is refused', async () => {
    const { service, tx } = build({ invites: [invite()] });
    tx.householdInvite.updateMany.mockImplementationOnce(() => Promise.resolve({ count: 0 }));

    await expect(service.claim(tx as never, 'tok-1', 'x@example.test', 'user-9')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INVITE_INVALID' },
    });
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});

describe('hashInvite', () => {
  it('is the SHA-256 of the token, so the token itself is never stored', () => {
    expect(hashInvite('abc')).toBe(sha256('abc'));
    expect(hashInvite('abc')).toHaveLength(64);
  });
});
