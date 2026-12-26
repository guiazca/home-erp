import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Argon2 is replaced by a marker so the flow is tested, not the hashing (passwords.spec.ts covers it).
vi.mock('./passwords', () => ({
  CURRENT_HASH_VERSION: 1,
  MIN_PASSWORD_LENGTH: 12,
  hashPassword: (p: string) => Promise.resolve(`hash:${p}`),
  verifyPassword: (hash: string, p: string) => Promise.resolve(hash === `hash:${p}`),
}));
vi.mock('./auth.service', () => ({
  generateSessionToken: () => ({ token: 'rotated-token', tokenHash: 'rotated-hash' }),
}));
vi.mock('./password-reset', () => ({
  hashResetToken: (t: string) => `h(${t})`,
  issueResetToken: vi.fn(() => Promise.resolve({ token: 'link-token', expiresAt: new Date('2026-12-22T12:00:00.000Z') })),
  lockResetsOf: vi.fn(() => Promise.resolve(undefined)),
}));

import { PasswordService } from './password.service';
import { issueResetToken } from './password-reset';

const LONG = 'a-long-new-password';
const ACTOR = { userId: 'user-1', householdId: 'household-1', sessionId: 'session-1' };

function build() {
  const tx = {
    oAuthCode: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    oAuthGrant: { updateManyAndReturn: vi.fn().mockResolvedValue([]) },
    user: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({}),
    },
    session: {
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      update: vi.fn().mockResolvedValue({}),
    },
    passwordResetToken: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn(),
    },
    householdMembership: {
      findFirst: vi.fn().mockResolvedValue({ householdId: 'household-1', userId: 'target-user', id: 'membership-1' }),
      count: vi.fn().mockResolvedValue(0),
    },
    auditEvent: { create: vi.fn().mockResolvedValue({}) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  const prisma = {
    user: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'user-1', passwordHash: 'hash:current-password' }) },
    passwordResetToken: { findUnique: vi.fn().mockResolvedValue(null) },
    householdMembership: tx.householdMembership,
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const throttle = { begin: vi.fn().mockResolvedValue({ succeeded: vi.fn().mockResolvedValue(undefined) }) };
  const instance = { isAdmin: vi.fn().mockResolvedValue(false) };
  const service = new PasswordService(prisma as never, instance as never, throttle as never);
  return { service, prisma, tx, throttle, instance };
}

describe('PasswordService.change', () => {
  let t: ReturnType<typeof build>;
  beforeEach(() => {
    t = build();
  });

  it('refuses a new password below the minimum before any check or throttle', async () => {
    await expect(t.service.change(ACTOR, { currentPassword: 'current-password', newPassword: 'short' })).rejects.toMatchObject({
      response: { messageCode: 'AUTH_PASSWORD_TOO_SHORT', messageParams: { min: 12 } },
    });
    expect(t.throttle.begin).not.toHaveBeenCalled();
  });

  it('refuses a wrong current password, counts it against the throttle, and changes nothing', async () => {
    const failed = { succeeded: vi.fn() };
    t.throttle.begin.mockResolvedValueOnce(failed);
    await expect(t.service.change(ACTOR, { currentPassword: 'fake-wrong-password', newPassword: LONG }, '10.0.0.1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(t.throttle.begin).toHaveBeenCalledWith('10.0.0.1', 'password|user-1');
    expect(failed.succeeded).not.toHaveBeenCalled();
    expect(t.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('changes the password conditionally on the old hash, ends the other sessions and rotates this one', async () => {
    const result = await t.service.change(ACTOR, { currentPassword: 'current-password', newPassword: LONG });

    expect(t.tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', passwordHash: 'hash:current-password' },
      data: { passwordHash: `hash:${LONG}`, hashVersion: 1 },
    });
    expect(t.tx.session.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null, id: { not: 'session-1' } },
      data: { revokedAt: expect.any(Date) },
    });
    expect(t.tx.session.update).toHaveBeenCalledWith({ where: { id: 'session-1' }, data: { tokenHash: 'rotated-hash' } });
    expect(result).toEqual({ otherSessionsEnded: 2, token: 'rotated-token' });
    expect(t.tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({ action: 'password.changed', actorId: 'user-1' });
  });

  it('takes the reset-lock of the account before writing, as ADR-0032 orders the locks (L2-01)', async () => {
    const { lockResetsOf } = await import('./password-reset');
    const order: string[] = [];
    vi.mocked(lockResetsOf).mockImplementationOnce(() => {
      order.push('lock');
      return Promise.resolve(undefined);
    });
    t.tx.user.updateMany.mockImplementationOnce(() => {
      order.push('write');
      return Promise.resolve({ count: 1 });
    });

    await t.service.change(ACTOR, { currentPassword: 'current-password', newPassword: LONG });

    expect(order).toEqual(['lock', 'write']);
  });

  it('refuses when another change or reset won the race, leaving the session untouched', async () => {
    t.tx.user.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(t.service.change(ACTOR, { currentPassword: 'current-password', newPassword: LONG })).rejects.toMatchObject({
      response: { messageCode: 'AUTH_PASSWORD_CHANGED_CONCURRENTLY' },
    });
    expect(t.tx.session.update).not.toHaveBeenCalled();
  });
});

describe('PasswordService.issue', () => {
  const admin = { userId: 'admin-1', householdId: 'household-1' };
  let t: ReturnType<typeof build>;
  beforeEach(() => {
    t = build();
    t.instance.isAdmin.mockResolvedValue(true);
  });

  it('is refused to anyone who is not the instance administrator', async () => {
    t.instance.isAdmin.mockResolvedValue(false);
    await expect(t.service.issue(admin, 'membership-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(issueResetToken).not.toHaveBeenCalled();
  });

  it('only finds members of the administrator’s own household (no cross-household recovery)', async () => {
    t.tx.householdMembership.findFirst.mockResolvedValueOnce(null);
    await expect(t.service.issue(admin, 'membership-foreign')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_MEMBER_NOT_FOUND' },
    });
    expect(t.tx.householdMembership.findFirst).toHaveBeenCalledWith({
      where: { id: 'membership-foreign', householdId: 'household-1' },
    });
  });

  it('refuses to create a recovery link for the administrator’s own membership', async () => {
    t.tx.householdMembership.findFirst.mockResolvedValueOnce({ householdId: 'household-1', userId: 'admin-1', id: 'm' });
    await expect(t.service.issue(admin, 'm')).rejects.toMatchObject({ response: { messageCode: 'AUTH_PASSWORD_USE_PROFILE' } });
  });

  it('refuses a withdrawn membership', async () => {
    t.tx.householdMembership.findFirst.mockResolvedValueOnce({
      householdId: 'household-1',
      userId: 'target-user',
      id: 'm',
      revokedAt: new Date(),
    });
    await expect(t.service.issue(admin, 'm')).rejects.toMatchObject({ response: { messageCode: 'AUTH_ACCESS_REVOKED' } });
  });

  it('refuses a recovery link for a household OWNER: the instance administrator cannot take over an owner’s account', async () => {
    t.tx.householdMembership.findFirst.mockResolvedValueOnce({
      householdId: 'household-1',
      userId: 'owner-user',
      id: 'm',
      role: 'OWNER',
      revokedAt: null,
    });
    await expect(t.service.issue(admin, 'm')).rejects.toMatchObject({ response: { messageCode: 'AUTH_RECOVERY_OWNER_REFUSED' } });
    expect(issueResetToken).not.toHaveBeenCalled();
  });

  it('refuses when the account also belongs to another household, so this one cannot take it over', async () => {
    t.tx.householdMembership.count.mockResolvedValueOnce(1);
    await expect(t.service.issue(admin, 'membership-1')).rejects.toMatchObject({
      response: { messageCode: 'AUTH_RECOVERY_ACCOUNT_SHARED' },
    });
    // Only an active membership counts: a household that already withdrew access no longer shares the password (senior review L2-08).
    expect(t.tx.householdMembership.count).toHaveBeenCalledWith({
      where: { userId: 'target-user', householdId: { not: 'household-1' }, revokedAt: null },
    });
  });

  it('locks the membership before checking it, then returns the link once', async () => {
    const result = await t.service.issue(admin, 'membership-1');
    expect(t.tx.$queryRaw).toHaveBeenCalled();
    expect(issueResetToken).toHaveBeenCalledWith(expect.anything(), {
      userId: 'target-user',
      householdId: 'household-1',
      createdById: 'admin-1',
    });
    expect(result).toEqual({ token: 'link-token', expiresAt: '2026-12-22T12:00:00.000Z' });
  });
});

describe('PasswordService.reset', () => {
  let t: ReturnType<typeof build>;
  beforeEach(() => {
    t = build();
  });

  it('refuses a short new password before looking at the link', async () => {
    await expect(t.service.reset('token', 'short')).rejects.toBeInstanceOf(BadRequestException);
    expect(t.prisma.passwordResetToken.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown link', null],
    ['a used link', { id: 'l', userId: 'u', usedAt: new Date(), revokedAt: null, expiresAt: new Date(Date.now() + 60_000) }],
    ['a revoked link', { id: 'l', userId: 'u', usedAt: null, revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }],
    ['an expired link', { id: 'l', userId: 'u', usedAt: null, revokedAt: null, expiresAt: new Date(Date.now() - 1) }],
  ])('refuses %s with the same message, and hashes no password', async (_label, link) => {
    t.prisma.passwordResetToken.findUnique.mockResolvedValueOnce(link);
    await expect(t.service.reset('token', LONG)).rejects.toMatchObject({
      response: { messageCode: 'AUTH_RECOVERY_LINK_INVALID' },
    });
    expect(t.throttle.begin).toHaveBeenCalledWith(undefined, 'reset');
    expect(t.tx.user.update).not.toHaveBeenCalled();
  });

  it('looks the link up by its hash, never by the token', async () => {
    await expect(t.service.reset('plain-token', LONG)).rejects.toBeInstanceOf(NotFoundException);
    expect(t.prisma.passwordResetToken.findUnique).toHaveBeenCalledWith({ where: { tokenHash: 'h(plain-token)' } });
  });

  it('sets the password, consumes the link once, ends every session and audits', async () => {
    const now = Date.now();
    t.prisma.passwordResetToken.findUnique.mockResolvedValueOnce({
      id: 'link-1',
      userId: 'user-1',
      householdId: 'household-1',
      usedAt: null,
      revokedAt: null,
      expiresAt: new Date(now + 60_000),
    });
    await expect(t.service.reset('token', LONG, '10.0.0.2')).resolves.toEqual({ reset: true });

    expect(t.tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'link-1', usedAt: null, revokedAt: null, expiresAt: { gt: expect.any(Date) } },
      data: { usedAt: expect.any(Date) },
    });
    expect(t.tx.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { passwordHash: `hash:${LONG}`, hashVersion: 1 },
    });
    expect(t.tx.session.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(t.tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: 'household-1',
      action: 'password.reset',
      actorId: 'user-1',
    });
  });

  it('refuses when a concurrent request already consumed the link', async () => {
    t.prisma.passwordResetToken.findUnique.mockResolvedValueOnce({
      id: 'link-1',
      userId: 'user-1',
      householdId: 'household-1',
      usedAt: null,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    t.tx.passwordResetToken.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(t.service.reset('token', LONG)).rejects.toMatchObject({
      response: { messageCode: 'AUTH_RECOVERY_LINK_INVALID' },
    });
    expect(t.tx.user.update).not.toHaveBeenCalled();
  });
});
