/**
 * OAuth for remote MCP clients over HTTP (ADR-0051): routes, guards, redirects and
 * the RFC 6749 error shape, through the real app. Synthetic data only.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

const RESOURCE = 'https://mcp.example.test/mcp';
const ISSUER = 'https://api.example.test';
const WEB = 'https://erp.example.test';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'Vq3-Xa_9Kb2Lm7Pc4Rt8Ws1Yz5Hn6Jd0Fg2Ev4Tu8Ip';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

let t: TestApp;
let owner: Session;

beforeAll(async () => {
  vi.stubEnv('OAUTH_ISSUER_URL', ISSUER);
  vi.stubEnv('OAUTH_RESOURCE_URL', RESOURCE);
  vi.stubEnv('PUBLIC_WEB_URL', WEB);
  t = await startApp();
  await openRegistration(t.prisma);
  await t.prisma.oAuthRefreshToken.deleteMany();
  await t.prisma.oAuthCode.deleteMany();
  await t.prisma.oAuthGrant.deleteMany();
  await t.prisma.oAuthClient.deleteMany();
  owner = await signUp(t, 'OAuth Http Dono');
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await t.close();
});

async function registerClient(): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/oauth/register')
    .send({ client_name: 'Cliente sintético', redirect_uris: [REDIRECT] })
    .expect(201);
  return res.body.client_id as string;
}

function authorizeQuery(clientId: string, overrides: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'estado-sintetico',
    resource: RESOURCE,
    scope: 'home-erp:read',
    ...overrides,
  });
  return params.toString();
}

async function createAccount(s: Session, name: string): Promise<string> {
  const res = await t
    .http()
    .post('/api/v1/finance/accounts')
    .set('Cookie', s.cookie)
    .send({ name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00', openingBalanceDate: '2026-01-01' })
    .expect(201);
  return res.body.id as string;
}

/** Approves the client as this session's user, then exchanges the code: the token belongs to that household. */
async function accessTokenFor(s: Session, clientId: string): Promise<string> {
  const decided = await t
    .http()
    .post('/api/v1/oauth/authorization-request/decision')
    .set('Cookie', s.cookie)
    .send({ ...Object.fromEntries(new URLSearchParams(authorizeQuery(clientId))), decision: 'approve' })
    .expect(200);
  const code = new URL(decided.body.redirectTo as string).searchParams.get('code');
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: code as string,
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
    resource: RESOURCE,
  });
  const tokens = await t.http().post('/api/v1/oauth/token').type('form').send(form.toString()).expect(200);
  return tokens.body.access_token as string;
}

describe('OAuth over HTTP (ADR-0051)', () => {
  it('publishes RFC 8414 metadata at the root, outside the API prefix, with PKCE S256 only', async () => {
    const res = await t.http().get('/.well-known/oauth-authorization-server').expect(200);
    expect(res.body).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/api/v1/oauth/authorize`,
      token_endpoint: `${ISSUER}/api/v1/oauth/token`,
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('sends the browser to the consent screen for a valid request', async () => {
    const clientId = await registerClient();
    const res = await t
      .http()
      .get(`/api/v1/oauth/authorize?${authorizeQuery(clientId)}`)
      .expect(302);
    const location = new URL(res.headers.location as string);
    expect(location.origin + location.pathname).toBe(`${WEB}/oauth/consent`);
    expect(location.searchParams.get('code_challenge')).toBe(CHALLENGE);
  });

  it('answers an untrusted redirect with a JSON error, never a redirect', async () => {
    const clientId = await registerClient();
    const res = await t
      .http()
      .get(`/api/v1/oauth/authorize?${authorizeQuery(clientId, { redirect_uri: 'https://evil.example.test/cb' })}`)
      .expect(400);
    expect(res.body.error).toBe('invalid_request');
    expect(res.headers.location).toBeUndefined();
  });

  it('sends a plain-PKCE error back to the client it trusts', async () => {
    const clientId = await registerClient();
    const res = await t
      .http()
      .get(`/api/v1/oauth/authorize?${authorizeQuery(clientId, { code_challenge_method: 'plain' })}`)
      .expect(302);
    const location = new URL(res.headers.location as string);
    expect(location.origin + location.pathname).toBe(REDIRECT);
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('state')).toBe('estado-sintetico');
  });

  it('keeps the consent data and the decision behind the owner session', async () => {
    const clientId = await registerClient();
    await t
      .http()
      .get(`/api/v1/oauth/authorization-request?${authorizeQuery(clientId)}`)
      .expect(401);
    await t.http().post('/api/v1/oauth/authorization-request/decision').send({ decision: 'approve' }).expect(401);

    const res = await t
      .http()
      .get(`/api/v1/oauth/authorization-request?${authorizeQuery(clientId)}`)
      .set('Cookie', owner.cookie)
      .expect(200);
    expect(res.body).toEqual({ clientName: 'Cliente sintético', scope: 'home-erp:read', householdName: 'Casa OAuth Http Dono' });
  });

  it('names only the household of the owner who is asked, never another household', async () => {
    const other = await signUp(t, 'OAuth Outra Casa');
    const clientId = await registerClient();
    const mine = await t
      .http()
      .get(`/api/v1/oauth/authorization-request?${authorizeQuery(clientId)}`)
      .set('Cookie', owner.cookie)
      .expect(200);
    const theirs = await t
      .http()
      .get(`/api/v1/oauth/authorization-request?${authorizeQuery(clientId)}`)
      .set('Cookie', other.cookie)
      .expect(200);

    expect(mine.body.householdName).toBe('Casa OAuth Http Dono');
    expect(theirs.body.householdName).toBe('Casa OAuth Outra Casa');
    expect(JSON.stringify(mine.body)).not.toContain('Casa OAuth Outra Casa');
    // A household named in the request is ignored: the session decides.
    const spoofed = await t
      .http()
      .get(`/api/v1/oauth/authorization-request?${authorizeQuery(clientId)}&household_id=${other.householdId}`)
      .set('Cookie', owner.cookie)
      .expect(200);
    expect(spoofed.body.householdName).toBe('Casa OAuth Http Dono');
  });

  it('approves with a JSON body, then exchanges the code with a form-encoded token request', async () => {
    const clientId = await registerClient();
    const decided = await t
      .http()
      .post('/api/v1/oauth/authorization-request/decision')
      .set('Cookie', owner.cookie)
      .send({ ...Object.fromEntries(new URLSearchParams(authorizeQuery(clientId))), decision: 'approve' })
      .expect(200);
    const code = new URL(decided.body.redirectTo as string).searchParams.get('code');
    expect(code).toBeTruthy();

    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code as string,
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      resource: RESOURCE,
    });
    const tokens = await t.http().post('/api/v1/oauth/token').type('form').send(form.toString()).expect(200);
    expect(tokens.headers['cache-control']).toBe('no-store');
    expect(tokens.body).toMatchObject({ token_type: 'Bearer', scope: 'home-erp:read' });

    // The MCP route the credential is allowed to use (ADR-0034).
    const accounts = await t.http().get('/api/v1/finance/accounts').set('Authorization', `Bearer ${tokens.body.access_token}`).expect(200);
    expect(Array.isArray(accounts.body)).toBe(true);

    // A route the credential is not allowed to use is still closed.
    await t.http().get('/api/v1/auth/me').set('Authorization', `Bearer ${tokens.body.access_token}`).expect(403);
  });

  it('each household token reads its own accounts and never the other household\u2019s (I1, senior review L5-02)', async () => {
    const outsider = await signUp(t, 'OAuth Http Outra Casa');
    const clientId = await registerClient();
    const mine = await createAccount(owner, 'Conta OAuth casa A');
    const theirs = await createAccount(outsider, 'Conta OAuth casa B');

    const tokenA = await accessTokenFor(owner, clientId);
    const tokenB = await accessTokenFor(outsider, clientId);
    const listA = await t.http().get('/api/v1/finance/accounts').set('Authorization', `Bearer ${tokenA}`).expect(200);
    const listB = await t.http().get('/api/v1/finance/accounts').set('Authorization', `Bearer ${tokenB}`).expect(200);

    expect(JSON.stringify(listA.body)).toContain(mine);
    expect(JSON.stringify(listA.body)).not.toContain(theirs);
    expect(JSON.stringify(listB.body)).toContain(theirs);
    expect(JSON.stringify(listB.body)).not.toContain(mine);
    // The by-id route is closed to API credentials altogether (ADR-0034), so it refuses before reaching the household check.
    const byId = await t.http().get(`/api/v1/finance/accounts/${theirs}`).set('Authorization', `Bearer ${tokenA}`).expect(403);
    expect(byId.body).toMatchObject({ messageCode: 'AUTH_CREDENTIAL_ROUTE_DENIED' });
  });

  it('refuses a bad token exchange with an RFC 6749 error body and no-store', async () => {
    const clientId = await registerClient();
    const res = await t
      .http()
      .post('/api/v1/oauth/token')
      .type('form')
      .send(
        new URLSearchParams({
          grant_type: 'authorization_code',
          code: 'x'.repeat(43),
          client_id: clientId,
          redirect_uri: REDIRECT,
          code_verifier: VERIFIER,
          resource: RESOURCE,
        }).toString(),
      )
      .expect(400);
    expect(res.body).toEqual({ error: 'invalid_grant', error_description: expect.any(String) });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers revocation with 200 whatever the token is', async () => {
    await t
      .http()
      .post('/api/v1/oauth/revoke')
      .type('form')
      .send(new URLSearchParams({ token: 'y'.repeat(43) }).toString())
      .expect(200);
  });

  it('refuses an unsupported grant type, and a malformed registration', async () => {
    const grant = await t.http().post('/api/v1/oauth/token').type('form').send('grant_type=password').expect(400);
    expect(grant.body.error).toBe('unsupported_grant_type');
    await t
      .http()
      .post('/api/v1/oauth/register')
      .send({ redirect_uris: ['http://example.test/cb'] })
      .expect(400);
  });

  it('refuses a decision that is neither yes nor no, without giving a code', async () => {
    const clientId = await registerClient();
    const res = await t
      .http()
      .post('/api/v1/oauth/authorization-request/decision')
      .set('Cookie', owner.cookie)
      .send({ ...Object.fromEntries(new URLSearchParams(authorizeQuery(clientId))), decision: 'talvez' })
      .expect(400);
    expect(res.body).toMatchObject({ error: 'invalid_request' });
    expect(res.body).not.toHaveProperty('redirectTo');
  });

  it('limits client registration per address, and says when to try again', async () => {
    let last: { status: number; headers: Record<string, string | string[] | undefined> } | undefined;
    for (let i = 0; i < 25; i += 1) {
      last = await t
        .http()
        .post('/api/v1/oauth/register')
        .send({ client_name: 'Cliente sintético', redirect_uris: [REDIRECT] });
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(Number(last?.headers['retry-after'])).toBeGreaterThan(0);
  });
});
