/**
 * OAuth authorization server for remote MCP clients (ADR-0051) against a real
 * PostgreSQL. Synthetic data only. Every refusal here is a security property.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { AuthService, hashToken, type AuthenticatedContext } from '../../src/platform/auth/auth.service';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { InvitesService } from '../../src/platform/auth/invites.service';
import { InstanceService } from '../../src/platform/instance/instance.service';
import { OAuthError, OAuthService } from '../../src/platform/oauth/oauth.service';
import { revokeUserGrants } from '../../src/platform/oauth/revoke-user-grants';
import { removeOAuthClient } from '../../src/platform/cli/oauth-client';
import { PasswordService } from '../../src/platform/auth/password.service';
import { issueResetToken } from '../../src/platform/auth/password-reset';
import { hashPassword } from '../../src/platform/auth/passwords';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
const RESOURCE = 'https://mcp.example.test/mcp';
const ISSUER = 'https://api.example.test';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'Vq3-Xa_9Kb2Lm7Pc4Rt8Ws1Yz5Hn6Jd0Fg2Ev4Tu8Ip';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

let oauth: OAuthService;
let auth: AuthService;
let passwords: PasswordService;

beforeAll(async () => {
  await prisma.oAuthRefreshToken.deleteMany();
  await prisma.oAuthCode.deleteMany();
  await prisma.oAuthGrant.deleteMany();
  await prisma.oAuthClient.deleteMany();
  vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');
  vi.stubEnv('OAUTH_ISSUER_URL', ISSUER);
  vi.stubEnv('OAUTH_RESOURCE_URL', RESOURCE);
  oauth = new OAuthService(prisma);
  const instance = new InstanceService(prisma);
  const throttle = new CredentialThrottle();
  passwords = new PasswordService(prisma, instance, throttle);
  auth = new AuthService(prisma, instance, new InvitesService(prisma, instance, throttle), throttle);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

async function makeUser(householdId: string, label: string, role = 'OWNER') {
  const userId = newId();
  await prisma.user.create({
    data: { id: userId, email: `oauth-${label}-${userId.slice(-8)}@example.test`, passwordHash: 'x', displayName: `Sintético ${label}` },
  });
  await prisma.householdMembership.create({ data: { id: newId(), householdId, userId, role } });
  return userId;
}

function contextOf(userId: string, householdId: string, apiReadOnly = false): AuthenticatedContext {
  return { userId, householdId, role: 'OWNER', personId: null, sessionId: newId(), ...(apiReadOnly ? { apiReadOnly: true } : {}) };
}

async function registerClient(redirect = REDIRECT) {
  const client = await oauth.register({ client_name: 'Cliente sintético', redirect_uris: [redirect] });
  return client.client_id;
}

function requestParams(clientId: string, overrides: Record<string, string> = {}) {
  return {
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'estado-sintetico',
    resource: RESOURCE,
    scope: 'home-erp:read',
    ...overrides,
  };
}

function codeFrom(redirectTo: string): string {
  const url = new URL(redirectTo);
  const code = url.searchParams.get('code');
  if (!code) throw new Error(`sem código em ${redirectTo}`);
  return code;
}

function tokenForm(code: string, clientId: string, overrides: Record<string, string> = {}) {
  return {
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
    resource: RESOURCE,
    ...overrides,
  };
}

async function expectOAuthError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(OAuthError);
  await promise.catch((error: OAuthError) => expect(error.code).toBe(code));
}

async function approve(userId: string, householdId: string, clientId: string) {
  const redirect = await oauth.decide(contextOf(userId, householdId), requestParams(clientId), 'approve');
  return codeFrom(redirect);
}

describe('OAuth for remote MCP clients (ADR-0051)', () => {
  it('runs the full flow: the access token reads only the granting household, and refresh rotates it', async () => {
    const h = await makeHousehold(prisma, 'OAuthFlow');
    const userId = await makeUser(h.householdId, 'flow');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const first = await oauth.token(tokenForm(code, clientId));
    expect(first).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'home-erp:read' });

    const context = await auth.validateSession(first.access_token);
    expect(context).toMatchObject({ userId, householdId: h.householdId, apiReadOnly: true });

    const refreshed = await oauth.token({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId });
    expect(refreshed.access_token).not.toBe(first.access_token);
    expect(await auth.validateSession(first.access_token)).toBeNull();
    expect(await auth.validateSession(refreshed.access_token)).toMatchObject({ householdId: h.householdId });
  });

  it('refuses a wrong PKCE verifier, and refuses the code once it was spent', async () => {
    const h = await makeHousehold(prisma, 'OAuthPkce');
    const userId = await makeUser(h.householdId, 'pkce');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    await expectOAuthError(oauth.token(tokenForm(code, clientId, { code_verifier: 'B'.repeat(43) })), 'invalid_grant');

    const good = await approve(userId, h.householdId, clientId);
    await oauth.token(tokenForm(good, clientId));
    await expectOAuthError(oauth.token(tokenForm(good, clientId)), 'invalid_grant');
  });

  it('revokes the grant when a spent code comes back, so the token it produced stops working', async () => {
    const h = await makeHousehold(prisma, 'OAuthCodeReuse');
    const userId = await makeUser(h.householdId, 'codereuse');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(code, clientId));
    await expectOAuthError(oauth.token(tokenForm(code, clientId)), 'invalid_grant');
    expect(await auth.validateSession(issued.access_token)).toBeNull();
  });

  it('refuses a code used with another redirect URI, client or resource, and an expired code', async () => {
    const h = await makeHousehold(prisma, 'OAuthBinding');
    const userId = await makeUser(h.householdId, 'binding');
    const clientId = await registerClient();
    const other = await registerClient('http://localhost:6274/oauth/callback');

    const code = await approve(userId, h.householdId, clientId);
    await expectOAuthError(oauth.token(tokenForm(code, other)), 'invalid_grant');
    await expectOAuthError(oauth.token(tokenForm(code, clientId, { resource: 'https://other.example.test/mcp' })), 'invalid_grant');

    const fresh = await approve(userId, h.householdId, clientId);
    await prisma.oAuthCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await expectOAuthError(oauth.token(tokenForm(fresh, clientId)), 'invalid_grant');
  });

  it('revokes the whole grant when a spent refresh token is replayed', async () => {
    const h = await makeHousehold(prisma, 'OAuthReplay');
    const userId = await makeUser(h.householdId, 'replay');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const first = await oauth.token(tokenForm(code, clientId));
    const second = await oauth.token({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId });

    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
    expect(await auth.validateSession(second.access_token)).toBeNull();
    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: second.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
  });

  it('revokes the grant on RFC 7009 revocation, and revealing nothing about unknown tokens', async () => {
    const h = await makeHousehold(prisma, 'OAuthRevoke');
    const userId = await makeUser(h.householdId, 'revoke');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(code, clientId));
    await oauth.revoke(issued.refresh_token);
    expect(await auth.validateSession(issued.access_token)).toBeNull();
    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
    await expect(oauth.revoke('x'.repeat(40))).resolves.toBeUndefined();
  });

  it('the code, access token and refresh token expire on the ADR-0051 clock: 60 s, 1 h and 90 days (senior review L5-04)', async () => {
    const h = await makeHousehold(prisma, 'OAuthTtl');
    const userId = await makeUser(h.householdId, 'ttl');
    const clientId = await registerClient();
    const SLACK_MS = 5_000;

    const code = await approve(userId, h.householdId, clientId);
    const codeRow = await prisma.oAuthCode.findUniqueOrThrow({ where: { codeHash: hashToken(code) } });
    expect(Math.abs(codeRow.expiresAt.getTime() - Date.now() - 60_000)).toBeLessThan(SLACK_MS);

    const issued = await oauth.token(tokenForm(code, clientId));
    const session = await prisma.session.findUniqueOrThrow({ where: { tokenHash: hashToken(issued.access_token) } });
    expect(Math.abs(session.expiresAt.getTime() - Date.now() - 3_600_000)).toBeLessThan(SLACK_MS);
    const refreshRow = await prisma.oAuthRefreshToken.findUniqueOrThrow({ where: { tokenHash: hashToken(issued.refresh_token) } });
    expect(Math.abs(refreshRow.expiresAt.getTime() - Date.now() - 90 * 24 * 3_600_000)).toBeLessThan(SLACK_MS);

    // Each clock ends the credential on its own: the access token after its hour, the refresh token after 90 days.
    await prisma.session.update({ where: { id: session.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await auth.validateSession(issued.access_token)).toBeNull();
    await prisma.oAuthRefreshToken.update({ where: { id: refreshRow.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
  });

  it('a membership revoked after the grant was issued ends the access token at once, and the grant at the next refresh (senior review L5-05)', async () => {
    const h = await makeHousehold(prisma, 'OAuthMemberLate');
    const userId = await makeUser(h.householdId, 'memberlate');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(code, clientId));
    expect(await auth.validateSession(issued.access_token)).toMatchObject({ householdId: h.householdId });

    await prisma.householdMembership.updateMany({ where: { userId, householdId: h.householdId }, data: { revokedAt: new Date() } });
    expect(await auth.validateSession(issued.access_token)).toBeNull();
    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
    const grant = await prisma.oAuthGrant.findFirstOrThrow({ where: { householdId: h.householdId, userId } });
    expect(grant.revokedAt).not.toBeNull();
  });

  it('revoking all the user sessions closes the access token at once (senior review L5-06)', async () => {
    const h = await makeHousehold(prisma, 'OAuthSessionRevoke');
    const userId = await makeUser(h.householdId, 'sessionrevoke');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(code, clientId));
    await auth.revokeAllSessions(userId);

    expect(await auth.validateSession(issued.access_token)).toBeNull();
  });

  it('revoking all the user sessions also ends the OAuth grant, so a refresh token stops working (ADR-0051 §7)', async () => {
    const h = await makeHousehold(prisma, 'OAuthSessionRevokeGrant');
    const userId = await makeUser(h.householdId, 'sessionrevokegrant');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(code, clientId));
    await auth.revokeAllSessions(userId);

    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
  });

  /** An authorized client: its tokens, and a check that its refresh token no longer works. */
  async function connected(label: string, role = 'OWNER') {
    const h = await makeHousehold(prisma, label);
    const userId = await makeUser(h.householdId, label.toLowerCase(), role);
    const clientId = await registerClient();
    const issued = await oauth.token(tokenForm(await approve(userId, h.householdId, clientId), clientId));
    const refresh = () => oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId });
    return { ...h, userId, clientId, issued, refresh };
  }

  it('changing the password ends the OAuth grant, with an audit event (ADR-0051 §7)', async () => {
    const c = await connected('OAuthPwChange');
    await prisma.user.update({ where: { id: c.userId }, data: { passwordHash: await hashPassword('dummy-old-password') } });
    const sessionId = newId();
    await prisma.session.create({
      data: { id: sessionId, userId: c.userId, tokenHash: `hash-${sessionId}`, expiresAt: new Date(Date.now() + 60_000) },
    });

    await passwords.change(
      { userId: c.userId, householdId: c.householdId, sessionId },
      { currentPassword: 'dummy-old-password', newPassword: 'dummy-new-password' },
    );

    await expectOAuthError(c.refresh(), 'invalid_grant');
    expect(await prisma.auditEvent.count({ where: { householdId: c.householdId, action: 'oauth.revoked' } })).toBe(1);
    // The browser session that made the change stays open.
    expect((await prisma.session.findUniqueOrThrow({ where: { id: sessionId } })).revokedAt).toBeNull();
  });

  it('a password reset ends the OAuth grant (ADR-0051 §7)', async () => {
    const c = await connected('OAuthPwReset');
    const { token } = await prisma.$transaction((tx) =>
      issueResetToken(tx, { userId: c.userId, householdId: c.householdId, createdById: null }),
    );
    await passwords.reset(token, 'dummy-new-password');
    await expectOAuthError(c.refresh(), 'invalid_grant');
  });

  it('revoking one user leaves the grants of another user alone', async () => {
    const a = await connected('OAuthRevokeA');
    const b = await connected('OAuthRevokeB');
    await auth.revokeAllSessions(a.userId);
    await expect(b.refresh()).resolves.toMatchObject({ access_token: expect.any(String) });
  });

  it('ending the grants of one household keeps those the same user gave in another', async () => {
    const c = await connected('OAuthTwoHomes');
    const other = await makeHousehold(prisma, 'OAuthTwoHomesB');
    await prisma.householdMembership.create({ data: { id: newId(), householdId: other.householdId, userId: c.userId, role: 'MEMBER' } });
    const kept = await oauth.token(tokenForm(await approve(c.userId, other.householdId, c.clientId), c.clientId));

    await prisma.$transaction((tx) => revokeUserGrants(tx, c.userId, { reason: 'membership-ended', householdId: c.householdId }));

    expect(await auth.validateSession(c.issued.access_token)).toBeNull();
    await expectOAuthError(c.refresh(), 'invalid_grant');
    expect(await auth.validateSession(kept.access_token)).toMatchObject({ householdId: other.householdId });
  });

  it('a code approved before the revocation can no longer be exchanged after it', async () => {
    const h = await makeHousehold(prisma, 'OAuthPendingCode');
    const userId = await makeUser(h.householdId, 'pendingcode');
    const clientId = await registerClient();
    const code = await approve(userId, h.householdId, clientId);
    await auth.revokeAllSessions(userId);
    await expectOAuthError(oauth.token(tokenForm(code, clientId)), 'invalid_grant');
  });

  it('a refresh that overlaps the revocation leaves no access token alive', async () => {
    const c = await connected('OAuthRefreshRace');
    let refreshing!: Promise<unknown>;
    await prisma.$transaction(async (tx) => {
      await revokeUserGrants(tx, c.userId, { reason: 'sessions-revoked' });
      await tx.session.updateMany({ where: { userId: c.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      // Starts while the revocation is not visible yet, so the refresh still reads a live grant.
      refreshing = c.refresh().then(
        () => 'issued',
        (error: unknown) => error,
      );
      await vi.waitFor(async () => {
        const waiting = await prisma.$queryRaw<unknown[]>`
          SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%oauth_grants%'`;
        expect(waiting.length).toBeGreaterThan(0);
      });
    });
    expect(await refreshing).toBeInstanceOf(OAuthError);
    expect(await prisma.session.count({ where: { userId: c.userId, revokedAt: null } })).toBe(0);
  });

  it('refuses to issue a grant to a user who lost access to the household before the exchange', async () => {
    const h = await makeHousehold(prisma, 'OAuthGone');
    const userId = await makeUser(h.householdId, 'gone');
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    await prisma.householdMembership.updateMany({ where: { userId, householdId: h.householdId }, data: { revokedAt: new Date() } });
    await expectOAuthError(oauth.token(tokenForm(code, clientId)), 'invalid_grant');
  });

  it('a read-only API credential can never authorize a client', async () => {
    const h = await makeHousehold(prisma, 'OAuthApiCred');
    const userId = await makeUser(h.householdId, 'apicred');
    const clientId = await registerClient();
    await expectOAuthError(oauth.decide(contextOf(userId, h.householdId, true), requestParams(clientId), 'approve'), 'access_denied');
  });

  it('a denial goes back to the client with access_denied and no code', async () => {
    const h = await makeHousehold(prisma, 'OAuthDeny');
    const userId = await makeUser(h.householdId, 'deny');
    const clientId = await registerClient();
    const redirect = new URL(await oauth.decide(contextOf(userId, h.householdId), requestParams(clientId), 'deny'));
    expect(redirect.searchParams.get('error')).toBe('access_denied');
    expect(redirect.searchParams.get('code')).toBeNull();
    expect(redirect.searchParams.get('iss')).toBe(ISSUER);
  });

  it('refuses unknown clients and untrusted redirect URIs without redirecting', async () => {
    await expectOAuthError(oauth.validateAuthorization(requestParams('nao-existe')), 'invalid_client');
    const clientId = await registerClient();
    await expectOAuthError(
      oauth.validateAuthorization(requestParams(clientId, { redirect_uri: 'https://evil.example.test/cb' })),
      'invalid_request',
    );
    await expect(oauth.register({ redirect_uris: ['https://evil.example.test/cb'] })).rejects.toBeInstanceOf(OAuthError);
  });

  it('refuses plain PKCE, a foreign resource or a write scope, with the error sent back to the client', async () => {
    const clientId = await registerClient();
    await expectOAuthError(oauth.validateAuthorization(requestParams(clientId, { code_challenge_method: 'plain' })), 'invalid_request');
    await expectOAuthError(
      oauth.validateAuthorization(requestParams(clientId, { resource: 'https://other.example.test/mcp' })),
      'invalid_target',
    );
    await expectOAuthError(oauth.validateAuthorization(requestParams(clientId, { scope: 'home-erp:write' })), 'invalid_scope');
  });

  it('keeps households apart: each grant only ever resolves to the household that approved it', async () => {
    const a = await makeHousehold(prisma, 'OAuthIsoA');
    const b = await makeHousehold(prisma, 'OAuthIsoB');
    const ua = await makeUser(a.householdId, 'isoa');
    const ub = await makeUser(b.householdId, 'isob');
    const clientId = await registerClient();

    const ta = await oauth.token(tokenForm(await approve(ua, a.householdId, clientId), clientId));
    const tb = await oauth.token(tokenForm(await approve(ub, b.householdId, clientId), clientId));
    expect((await auth.validateSession(ta.access_token))?.householdId).toBe(a.householdId);
    expect((await auth.validateSession(tb.access_token))?.householdId).toBe(b.householdId);
  });

  it('stores only hashes of codes, access tokens and refresh tokens', async () => {
    const h = await makeHousehold(prisma, 'OAuthHashes');
    const userId = await makeUser(h.householdId, 'hashes');
    const clientId = await registerClient();
    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(await approve(userId, h.householdId, clientId), clientId));

    // Positive checks first: the stored value is the hash of the token the client holds, so a
    // test that only looks for the raw value (or finds nothing) cannot pass by accident (senior review L5-03).
    expect(await prisma.oAuthCode.findUnique({ where: { codeHash: hashToken(code) } })).not.toBeNull();
    expect(await prisma.session.findUnique({ where: { tokenHash: hashToken(issued.access_token) } })).not.toBeNull();
    expect(await prisma.oAuthRefreshToken.findUnique({ where: { tokenHash: hashToken(issued.refresh_token) } })).not.toBeNull();
    // And the raw values are not stored anywhere.
    expect(await prisma.oAuthCode.findUnique({ where: { codeHash: code } })).toBeNull();
    expect(await prisma.session.findUnique({ where: { tokenHash: issued.access_token } })).toBeNull();
    expect(await prisma.oAuthRefreshToken.findUnique({ where: { tokenHash: issued.refresh_token } })).toBeNull();
  });
});

describe('revoking the owner credentials also ends OAuth grants (ADR-0051)', () => {
  it('a refresh token stops working after the CLI revokes the user credentials, even with no live access token', async () => {
    const { revokeApiTokens } = await import('../../src/platform/cli/api-token');
    const h = await makeHousehold(prisma, 'OAuthCliRevoke');
    const userId = await makeUser(h.householdId, 'clirevoke');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const clientId = await registerClient();

    const code = await approve(userId, h.householdId, clientId);
    const issued = await oauth.token(tokenForm(code, clientId));
    await prisma.session.updateMany({ where: { oauthGrantId: { not: null } }, data: { expiresAt: new Date(Date.now() - 1000) } });

    await revokeApiTokens(prisma, user.email);
    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
  });
});

describe('removing an OAuth client from the CLI (ADR-0051, D-06)', () => {
  it('after removal the client, its refresh tokens, its access tokens and new authorizations stop working', async () => {
    const h = await makeHousehold(prisma, 'OAuthClientRemoved');
    const userId = await makeUser(h.householdId, 'clientremoved');
    const clientId = await registerClient();
    const issued = await oauth.token(tokenForm(await approve(userId, h.householdId, clientId), clientId));
    expect(await auth.validateSession(issued.access_token)).toMatchObject({ householdId: h.householdId });
    const client = await prisma.oAuthClient.findUniqueOrThrow({ where: { clientId } });

    const { grants } = await removeOAuthClient(prisma, clientId);
    expect(grants).toBe(1);

    expect(await prisma.oAuthClient.findUnique({ where: { id: client.id } })).toBeNull();
    expect(await auth.validateSession(issued.access_token)).toBeNull();
    await expectOAuthError(
      oauth.token({ grant_type: 'refresh_token', refresh_token: issued.refresh_token, client_id: clientId }),
      'invalid_grant',
    );
    await expectOAuthError(oauth.validateAuthorization(requestParams(clientId)), 'invalid_client');
    const grant = await prisma.oAuthGrant.findFirstOrThrow({ where: { clientId, userId } });
    expect(grant.revokedAt).not.toBeNull();
    expect(await prisma.auditEvent.count({ where: { entityId: grant.id, action: 'oauth.revoked' } })).toBe(1);
  });

  it('a code approved before the removal cannot be exchanged after it, and no grant is created', async () => {
    const h = await makeHousehold(prisma, 'OAuthClientRemovedCode');
    const userId = await makeUser(h.householdId, 'clientremovedcode');
    const clientId = await registerClient();
    const code = await approve(userId, h.householdId, clientId);
    const grantsBefore = await prisma.oAuthGrant.count({ where: { clientId } });

    await removeOAuthClient(prisma, clientId);

    await expectOAuthError(oauth.token(tokenForm(code, clientId)), 'invalid_grant');
    expect(await prisma.oAuthGrant.count({ where: { clientId } })).toBe(grantsBefore);
  });

  it('refuses an unknown client id without touching any grant', async () => {
    await expect(removeOAuthClient(prisma, 'cliente-inexistente-sintetico')).rejects.toThrow('Não há nenhum cliente OAuth');
  });
});
