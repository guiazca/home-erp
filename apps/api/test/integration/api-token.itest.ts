/** Read-only API credentials (ADR-0034) against a real PostgreSQL. Synthetic data only. */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold } from './helpers';
import { AuthService } from '../../src/platform/auth/auth.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { issueApiToken, revokeApiTokens, runApiTokenCommand, MAX_API_TOKEN_DAYS } from '../../src/platform/cli/api-token';
import { hashToken } from '../../src/platform/auth/auth.service';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');

const auth = (() => {
  const instance = new InstanceService(prisma);
  const throttle = new CredentialThrottle();
  return new AuthService(prisma, instance, new InvitesService(prisma, instance, throttle), throttle);
})();

async function makeUser(householdId: string, label: string, isActive = true) {
  const userId = newId();
  const email = `api-token-${label}-${userId.slice(-8)}@example.test`;
  await prisma.user.create({
    data: { id: userId, email, passwordHash: 'x', displayName: `Sintético ${label}`, isActive },
  });
  await prisma.householdMembership.create({ data: { id: newId(), householdId, userId, role: 'OWNER' } });
  return { userId, email };
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe('API read-only credential (ADR-0034)', () => {
  it('issues a token that validates to its own household, flagged read-only, and stores only its hash', async () => {
    const a = await makeHousehold(prisma, 'TokA');
    const user = await makeUser(a.householdId, 'a');
    const token = await issueApiToken(prisma, user.email, 7);

    const context = await auth.validateSession(token);
    expect(context).toMatchObject({ userId: user.userId, householdId: a.householdId, role: 'OWNER', apiReadOnly: true });

    const stored = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) } });
    expect(stored?.apiReadOnly).toBe(true);
    expect(stored?.tokenHash).not.toBe(token);
  });

  it('a browser session carries no read-only flag', async () => {
    const h = await makeHousehold(prisma, 'Browser');
    const user = await makeUser(h.householdId, 'browser');
    const { createHash, randomBytes } = await import('node:crypto');
    const token = randomBytes(32).toString('base64url');
    await prisma.session.create({
      data: {
        id: newId(),
        userId: user.userId,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const context = await auth.validateSession(token);
    expect(context).not.toBeNull();
    expect(context).not.toHaveProperty('apiReadOnly');
  });

  it('keeps households apart: each token only ever resolves to its own household', async () => {
    const b1 = await makeHousehold(prisma, 'IsoB1');
    const b2 = await makeHousehold(prisma, 'IsoB2');
    const u1 = await makeUser(b1.householdId, 'iso1');
    const u2 = await makeUser(b2.householdId, 'iso2');
    const t1 = await issueApiToken(prisma, u1.email, 1);
    const t2 = await issueApiToken(prisma, u2.email, 1);
    expect((await auth.validateSession(t1))?.householdId).toBe(b1.householdId);
    expect((await auth.validateSession(t2))?.householdId).toBe(b2.householdId);
  });

  it('refuses a revoked token, and revoking touches only read-only credentials of that user', async () => {
    const h = await makeHousehold(prisma, 'Revoke');
    const user = await makeUser(h.householdId, 'revoke');
    const token = await issueApiToken(prisma, user.email, 30);
    expect(await auth.validateSession(token)).not.toBeNull();

    const revoked = await revokeApiTokens(prisma, user.email);
    expect(revoked).toBe(1);
    expect(await auth.validateSession(token)).toBeNull();
    expect(await revokeApiTokens(prisma, user.email)).toBe(0);

    const events = await prisma.auditEvent.findMany({ where: { householdId: h.householdId }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.action).sort()).toEqual(['api_token.issued', 'api_token.revoked']);
  });

  it('binds the credential to its household: revoking that membership ends it even if the user keeps another household', async () => {
    const first = await makeHousehold(prisma, 'BindFirst');
    const second = await makeHousehold(prisma, 'BindSecond');
    const user = await makeUser(first.householdId, 'bind');
    await prisma.householdMembership.create({ data: { id: newId(), householdId: second.householdId, userId: user.userId, role: 'OWNER' } });

    const token = await issueApiToken(prisma, user.email, 7);
    expect((await auth.validateSession(token))?.householdId).toBe(first.householdId);

    // Only the membership changes; the sessions are not ended here.
    await prisma.householdMembership.updateMany({
      where: { userId: user.userId, householdId: first.householdId },
      data: { revokedAt: new Date() },
    });
    expect(await auth.validateSession(token)).toBeNull();
  });

  it('refuses an expired token', async () => {
    const h = await makeHousehold(prisma, 'Expired');
    const user = await makeUser(h.householdId, 'expired');
    const token = await issueApiToken(prisma, user.email, 1);
    await prisma.session.updateMany({ where: { userId: user.userId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await auth.validateSession(token)).toBeNull();
  });

  it('refuses to issue for an inactive account, for an unknown email, and for a window out of range', async () => {
    const h = await makeHousehold(prisma, 'Refuse');
    const inactive = await makeUser(h.householdId, 'inactive', false);
    await expect(await refusalOf(issueApiToken(prisma, inactive.email, 7))).toContain('Não há nenhuma conta ativa');
    await expect(await refusalOf(issueApiToken(prisma, 'nobody-here@example.test', 7))).toContain('Não há nenhuma conta ativa');
    const active = await makeUser(h.householdId, 'window');
    for (const days of [0, MAX_API_TOKEN_DAYS + 1, 1.5]) {
      await expect(await refusalOf(issueApiToken(prisma, active.email, days))).toContain('prazo');
    }
  });
});

describe('linha de comandos da credencial (ADR-0034)', () => {
  function capture() {
    const out: string[] = [];
    const err: string[] = [];
    return { io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) }, out, err };
  }

  it('answers the usage message with exit code 2 for an unknown or incomplete command', async () => {
    const c = capture();
    expect(await runApiTokenCommand(prisma, ['fazer-nada'], c.io)).toBe(2);
    expect(await runApiTokenCommand(prisma, ['issue'], c.io)).toBe(2);
    expect(c.err.join('')).toContain('Uso: api-token.js');
  });

  it('prints the token once on stdout, with a 30-day default, and a warning on stderr', async () => {
    const h = await makeHousehold(prisma, 'CliIssue');
    const user = await makeUser(h.householdId, 'cli-issue');
    const c = capture();
    expect(await runApiTokenCommand(prisma, ['issue', user.email], c.io)).toBe(0);
    const token = c.out.join('').trim();
    expect(token.length).toBeGreaterThan(20);
    expect(c.err.join('')).toContain('não volta a ser mostrado');
    const context = await auth.validateSession(token);
    expect(context).toMatchObject({ householdId: h.householdId, apiReadOnly: true });
    const stored = await prisma.session.findFirstOrThrow({ where: { userId: user.userId, apiReadOnly: true } });
    const days = (stored.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31);
  });

  it('refuses --inbox for a household role that cannot write, with exit code 1 and nothing issued', async () => {
    const h = await makeHousehold(prisma, 'CliViewer');
    const user = newId();
    await prisma.user.create({
      data: {
        id: user,
        email: `api-token-viewer-${user.slice(-8)}@example.test`,
        passwordHash: 'x',
        displayName: 'Sintético leitor',
        isActive: true,
      },
    });
    await prisma.householdMembership.create({ data: { id: newId(), householdId: h.householdId, userId: user, role: 'VIEWER' } });
    const email = (await prisma.user.findUniqueOrThrow({ where: { id: user } })).email;
    const c = capture();
    expect(await runApiTokenCommand(prisma, ['issue', email, '7', '--inbox'], c.io)).toBe(1);
    expect(c.err.join('')).toContain('papel com escrita');
    expect(await prisma.session.count({ where: { userId: user, apiReadOnly: true } })).toBe(0);
  });

  it('revokes the credentials of an account and reports how many, then reports an unknown email as an error', async () => {
    const h = await makeHousehold(prisma, 'CliRevoke');
    const user = await makeUser(h.householdId, 'cli-revoke');
    await issueApiToken(prisma, user.email, 7);
    const c = capture();
    expect(await runApiTokenCommand(prisma, ['revoke', user.email], c.io)).toBe(0);
    expect(c.out.join('')).toContain('Credenciais revogadas: 1.');

    expect(await runApiTokenCommand(prisma, ['revoke', 'ninguem-aqui@example.test'], c.io)).toBe(1);
    expect(c.err.join('')).toContain('Não há nenhuma conta com esse email');
  });
});
