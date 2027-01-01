import { describe, expect, it, vi } from 'vitest';

vi.mock('../auth/auth.service', () => ({
  generateSessionToken: () => ({ token: 'plain-token', tokenHash: 'hash-of-plain-token' }),
}));

import { MAX_API_TOKEN_DAYS, issueApiToken, revokeApiTokens } from './api-token';

const EMAIL = 'Ana@Example.test';

function prismaWith(opts: {
  user?: { id: string; isActive: boolean; memberships: Array<{ householdId: string; role: string }> } | null;
  active?: Array<{ id: string; apiHouseholdId?: string }>;
}) {
  const user =
    opts.user === undefined ? { id: 'user-1', isActive: true, memberships: [{ householdId: 'household-1', role: 'OWNER' }] } : opts.user;
  const tx = {
    session: { create: vi.fn().mockResolvedValue({}), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    auditEvent: { create: vi.fn().mockResolvedValue({}) },
    oAuthGrant: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  return {
    tx,
    user: { findUnique: vi.fn().mockResolvedValue(user) },
    session: { findMany: vi.fn().mockResolvedValue(opts.active ?? []) },
    oAuthGrant: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
}

describe('issueApiToken', () => {
  it('refuses a lifetime outside 1 to 90 days before touching the database', async () => {
    const prisma = prismaWith({});
    await expect(issueApiToken(prisma as never, EMAIL, 0)).rejects.toThrow(`de 1 a ${MAX_API_TOKEN_DAYS} dias`);
    await expect(issueApiToken(prisma as never, EMAIL, MAX_API_TOKEN_DAYS + 1)).rejects.toThrow();
    await expect(issueApiToken(prisma as never, EMAIL, 1.5)).rejects.toThrow();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('refuses an unknown, inactive or household-less account with one generic message', async () => {
    for (const user of [
      null,
      { id: 'u', isActive: false, memberships: [{ householdId: 'h', role: 'OWNER' }] },
      { id: 'u', isActive: true, memberships: [] },
    ]) {
      const prisma = prismaWith({ user });
      await expect(issueApiToken(prisma as never, EMAIL, 30)).rejects.toThrow('Não há nenhuma conta ativa');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it('looks the account up by the normalised email', async () => {
    const prisma = prismaWith({});
    await issueApiToken(prisma as never, '  Ana@Example.test ', 30);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'ana@example.test' },
      include: { memberships: { where: { revokedAt: null }, take: 1, orderBy: { createdAt: 'asc' } } },
    });
  });

  it('refuses inbox submission for a read-only role, with nothing created', async () => {
    const prisma = prismaWith({ user: { id: 'u', isActive: true, memberships: [{ householdId: 'h', role: 'VIEWER' }] } });
    await expect(issueApiToken(prisma as never, EMAIL, 30, { inbox: true })).rejects.toThrow('papel com escrita');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a family tasks credential is issued alone, and only to a role that may write (ADR-0065)', async () => {
    const viewer = prismaWith({ user: { id: 'u', isActive: true, memberships: [{ householdId: 'h', role: 'VIEWER' }] } });
    await expect(issueApiToken(viewer as never, EMAIL, 30, { tasks: true })).rejects.toThrow('papel com escrita');
    for (const other of [{ inbox: true }, { priceWrite: true }]) {
      await expect(issueApiToken(prismaWith({}) as never, EMAIL, 30, { tasks: true, ...other })).rejects.toThrow('não se junta');
    }
    const prisma = prismaWith({});
    await issueApiToken(prisma as never, EMAIL, 30, { tasks: true });
    expect(prisma.tx.session.create.mock.calls[0]![0].data).toMatchObject({ apiReadOnly: true, apiFamilyTasks: true });
  });

  it('stores a read-only session with the hash only, scoped to the household, and audits it', async () => {
    const prisma = prismaWith({});
    const token = await issueApiToken(prisma as never, EMAIL, 7);
    expect(token).toBe('plain-token');

    const session = prisma.tx.session.create.mock.calls[0]![0].data as { expiresAt: Date } & Record<string, unknown>;
    expect(session).toMatchObject({
      userId: 'user-1',
      tokenHash: 'hash-of-plain-token',
      apiReadOnly: true,
      apiSubmitInbox: false,
      apiHouseholdId: 'household-1',
      userAgent: 'api-token-cli',
    });
    expect(Object.values(session)).not.toContain('plain-token');
    expect(session.expiresAt.getTime() - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
    expect(prisma.tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: 'household-1',
      actorType: 'SYSTEM',
      action: 'api_token.issued',
      entityType: 'Session',
    });
  });

  it('grants inbox submission only when asked for, to an OWNER (a writing role)', async () => {
    const prisma = prismaWith({});
    await issueApiToken(prisma as never, EMAIL, 30, { inbox: true });
    expect(prisma.tx.session.create.mock.calls[0]![0].data.apiSubmitInbox).toBe(true);
  });

  it('grants AI price write only when asked for (ADR-0056), and not inbox submission', async () => {
    const prisma = prismaWith({});
    await issueApiToken(prisma as never, EMAIL, 30, { priceWrite: true });
    expect(prisma.tx.session.create.mock.calls[0]![0].data).toMatchObject({ apiPriceWrite: true, apiSubmitInbox: false });
  });

  it('refuses AI price write for a read-only role, with nothing created', async () => {
    const prisma = prismaWith({ user: { id: 'u', isActive: true, memberships: [{ householdId: 'h', role: 'VIEWER' }] } });
    await expect(issueApiToken(prisma as never, EMAIL, 30, { priceWrite: true })).rejects.toThrow('papel com escrita');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('revokeApiTokens', () => {
  it('reports an unknown email without revoking anything', async () => {
    const prisma = prismaWith({ user: null });
    await expect(revokeApiTokens(prisma as never, EMAIL)).rejects.toThrow('Não há nenhuma conta com esse email');
  });

  it('returns zero when there is no active read-only credential', async () => {
    const prisma = prismaWith({ active: [] });
    await expect(revokeApiTokens(prisma as never, EMAIL)).resolves.toBe(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('revokes every active credential of the user and audits each one', async () => {
    const prisma = prismaWith({
      active: [
        { id: 's1', apiHouseholdId: 'household-1' },
        { id: 's2', apiHouseholdId: 'household-1' },
      ] as never,
    });
    await expect(revokeApiTokens(prisma as never, EMAIL)).resolves.toBe(2);
    expect(prisma.tx.session.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1', 's2'] } },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.tx.auditEvent.create).toHaveBeenCalledTimes(2);
    expect(prisma.tx.auditEvent.create.mock.calls[1]![0].data).toMatchObject({
      householdId: 'household-1',
      action: 'api_token.revoked',
      entityId: 's2',
    });
  });

  it('audits each revocation in the household the credential belongs to, not the first membership (L2-02)', async () => {
    // Household A was left (revoked) and sorts first; the credential belongs to B.
    const prisma = prismaWith({
      user: {
        id: 'user-1',
        isActive: true,
        memberships: [
          { householdId: 'household-A', role: 'OWNER' },
          { householdId: 'household-B', role: 'OWNER' },
        ],
      },
      active: [{ id: 's1', apiHouseholdId: 'household-B' }],
    });
    await expect(revokeApiTokens(prisma as never, EMAIL)).resolves.toBe(1);
    expect(prisma.tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({ householdId: 'household-B' });
  });

  it('refuses to revoke when the account has no household, leaving the credentials active', async () => {
    const prisma = prismaWith({
      user: { id: 'user-1', isActive: true, memberships: [] },
      active: [{ id: 's1' }],
    });
    await expect(revokeApiTokens(prisma as never, EMAIL)).rejects.toThrow('nenhum household associado');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a refused revocation leaves the OAuth grants untouched too (senior review 02 L2-06)', async () => {
    const prisma = prismaWith({
      user: { id: 'user-1', isActive: true, memberships: [] },
      active: [{ id: 's1', apiHouseholdId: 'household-1' }],
    });
    await expect(revokeApiTokens(prisma as never, EMAIL)).rejects.toThrow('nenhum household associado');
    expect(prisma.oAuthGrant.updateMany).not.toHaveBeenCalled();
  });

  it('revokes the OAuth grants inside the same transaction as the credentials (senior review 02 L2-06)', async () => {
    const prisma = prismaWith({ active: [{ id: 's1', apiHouseholdId: 'household-1' }] });
    await revokeApiTokens(prisma as never, EMAIL);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.tx.oAuthGrant.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.oAuthGrant.updateMany).not.toHaveBeenCalled();
  });
});
