import { describe, expect, it, vi } from 'vitest';
import { RESET_TTL_MS, hashResetToken, issueResetToken } from './password-reset';

const NOW = new Date('2026-12-01T10:00:00.000Z');

function txWith() {
  return {
    $executeRaw: vi.fn().mockResolvedValue(1),
    passwordResetToken: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue({}),
    },
    auditEvent: { create: vi.fn().mockResolvedValue({}) },
  };
}

describe('hashResetToken', () => {
  it('is deterministic and never equal to the token it protects', () => {
    expect(hashResetToken('abc')).toBe(hashResetToken('abc'));
    expect(hashResetToken('abc')).not.toBe('abc');
    expect(hashResetToken('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('issueResetToken', () => {
  it('stores only the hash, returns the token once, and expires one hour later', async () => {
    const tx = txWith();
    const { token, expiresAt } = await issueResetToken(tx as never, {
      userId: 'user-1',
      householdId: 'household-1',
      createdById: 'admin-1',
      now: NOW,
    });

    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(expiresAt.getTime()).toBe(NOW.getTime() + RESET_TTL_MS);
    const created = tx.passwordResetToken.create.mock.calls[0]![0].data;
    expect(created.tokenHash).toBe(hashResetToken(token));
    expect(JSON.stringify(created)).not.toContain(token);
    expect(created).toMatchObject({
      userId: 'user-1',
      householdId: 'household-1',
      createdById: 'admin-1',
      expiresAt,
    });
  });

  it('cancels the earlier unused links of the same user before issuing a new one', async () => {
    const tx = txWith();
    await issueResetToken(tx as never, { userId: 'user-1', householdId: 'household-1', createdById: 'admin-1', now: NOW });
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', usedAt: null, revokedAt: null },
      data: { revokedAt: NOW },
    });
  });

  it('takes the per-user lock before touching any link', async () => {
    const order: string[] = [];
    const tx = txWith();
    tx.$executeRaw.mockImplementation(() => {
      order.push('lock');
      return Promise.resolve(1);
    });
    tx.passwordResetToken.updateMany.mockImplementation(() => {
      order.push('revoke');
      return Promise.resolve({ count: 0 });
    });
    await issueResetToken(tx as never, { userId: 'user-1', householdId: 'household-1', createdById: 'admin-1' });
    expect(order).toEqual(['lock', 'revoke']);
  });

  it('audits a person’s issue as HUMAN and the server command line as SYSTEM', async () => {
    const human = txWith();
    await issueResetToken(human as never, { userId: 'user-1', householdId: 'household-1', createdById: 'admin-1', now: NOW });
    expect(human.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: 'household-1',
      actorType: 'HUMAN',
      actorId: 'admin-1',
      action: 'password.reset_issued',
      reason: null,
    });

    const system = txWith();
    await issueResetToken(system as never, { userId: 'user-1', householdId: 'household-1', createdById: null, now: NOW });
    expect(system.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      actorType: 'SYSTEM',
      actorId: null,
      reason: 'issued from the server command line',
    });
  });

  it('writes no audit event when the user has no household', async () => {
    const tx = txWith();
    await issueResetToken(tx as never, { userId: 'user-1', householdId: null, createdById: null, now: NOW });
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});
