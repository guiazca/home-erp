/**
 * Authorization server for remote MCP clients (ADR-0051). Clients are public, use
 * PKCE S256, and receive a read-only session (ADR-0034) as their access token.
 * Refresh tokens rotate, and reuse of a spent one revokes the whole grant.
 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { loadConfig } from '../config/env';
import { newId } from '../../shared/id';
import { generateSessionToken, hashToken, type AuthenticatedContext } from '../auth/auth.service';
import {
  ACCESS_TOKEN_TTL_MS,
  AUTHORIZATION_CODE_TTL_MS,
  READ_SCOPE,
  REFRESH_TOKEN_TTL_MS,
  isAllowedRedirectUri,
  isValidCodeChallenge,
  isValidCodeVerifier,
  pkceS256Matches,
  resolveScope,
} from './oauth-rules';
import { randomBytes } from 'node:crypto';
import { FixedWindowLimiter, type LimitResult } from './oauth-rate-limit';
import { auditStamp } from '../../shared/audit-event';

// Clients are re-registered on every reconnect, so the cap is a bound on abuse, not a quota.
// Registration itself is rate limited (see `limits.register`); ADR-0051 covers the rest.
const MAX_CLIENTS = 500;

/** An OAuth error in the RFC 6749 shape. `viaRedirect` means the redirect URI is already trusted. */
export class OAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly description: string,
    readonly viaRedirect?: { redirectUri: string; state?: string },
  ) {
    super(description);
  }
}

export type AuthorizationParams = Partial<
  Record<
    'client_id' | 'redirect_uri' | 'response_type' | 'code_challenge' | 'code_challenge_method' | 'state' | 'resource' | 'scope',
    unknown
  >
>;

export interface ValidatedRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state?: string;
  codeChallenge: string;
  resource: string;
  scope: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

@Injectable()
export class OAuthService {
  private readonly config = loadConfig();
  // Public endpoints, per client address (ADR-0051). Registration is the one an
  // attacker would use to fill the table, so it has the tightest window.
  private readonly limits = {
    register: new FixedWindowLimiter(20, 60 * 60 * 1000),
    token: new FixedWindowLimiter(60, 60 * 1000),
    revoke: new FixedWindowLimiter(60, 60 * 1000),
  };

  constructor(private readonly prisma: PrismaService) {}

  /** Counts one request on a public OAuth endpoint for this address. */
  checkRate(route: keyof OAuthService['limits'], key: string): LimitResult {
    return this.limits[route].hit(key);
  }

  /** The issuer and the resource must both be configured; otherwise the feature is off. */
  get enabled(): boolean {
    return this.config.oauthIssuerUrl !== undefined && this.config.oauthResourceUrl !== undefined;
  }

  get issuer(): string {
    if (!this.config.oauthIssuerUrl) throw new Error('OAuth is disabled: OAUTH_ISSUER_URL is not set.');
    return this.config.oauthIssuerUrl;
  }

  get resource(): string {
    if (!this.config.oauthResourceUrl) throw new Error('OAuth is disabled: OAUTH_RESOURCE_URL is not set.');
    return this.config.oauthResourceUrl;
  }

  get webUrl(): string {
    return this.config.publicWebUrl;
  }

  /** RFC 8414 metadata. Only what this server actually does. */
  metadata() {
    return {
      issuer: this.issuer,
      authorization_endpoint: `${this.issuer}/api/v1/oauth/authorize`,
      token_endpoint: `${this.issuer}/api/v1/oauth/token`,
      revocation_endpoint: `${this.issuer}/api/v1/oauth/revoke`,
      registration_endpoint: `${this.issuer}/api/v1/oauth/register`,
      scopes_supported: [READ_SCOPE],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
    };
  }

  /** Dynamic client registration (RFC 7591). Public clients only; the redirect URIs must be allowed. */
  async register(body: { client_name?: unknown; redirect_uris?: unknown }) {
    const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim() : 'MCP client';
    if (name.length > 100) throw new OAuthError('invalid_client_metadata', 400, 'client_name is too long.');

    const uris = body.redirect_uris;
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5 || !uris.every((u) => typeof u === 'string')) {
      throw new OAuthError('invalid_redirect_uri', 400, 'redirect_uris must be a list of 1 to 5 URIs.');
    }
    const redirectUris: string[] = uris;
    if (!redirectUris.every(isAllowedRedirectUri)) {
      throw new OAuthError('invalid_redirect_uri', 400, 'One or more redirect_uris are not allowed.');
    }

    const total = await this.prisma.oAuthClient.count();
    if (total >= MAX_CLIENTS) {
      throw new OAuthError('invalid_client_metadata', 400, 'The registered client limit has been reached.');
    }

    const clientId = newId();
    const issuedAt = new Date();
    await this.prisma.oAuthClient.create({
      data: { id: newId(), clientId, clientName: name, redirectUris },
    });
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(issuedAt.getTime() / 1000),
      client_name: name,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: READ_SCOPE,
    };
  }

  /**
   * Checks an authorization request. Errors before the redirect URI is trusted are
   * shown to the caller; later ones go back to the client, as RFC 6749 requires.
   */
  async validateAuthorization(params: AuthorizationParams): Promise<ValidatedRequest> {
    const clientId = typeof params.client_id === 'string' ? params.client_id : '';
    if (!clientId) throw new OAuthError('invalid_request', 400, 'client_id is missing.');
    const client = await this.prisma.oAuthClient.findUnique({ where: { clientId } });
    if (!client) throw new OAuthError('invalid_client', 400, 'Unknown client.');

    const redirectUri = typeof params.redirect_uri === 'string' ? params.redirect_uri : '';
    if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
      throw new OAuthError('invalid_request', 400, 'redirect_uri is not registered for this client.');
    }

    const state = typeof params.state === 'string' ? params.state : undefined;
    const via = { redirectUri, state };
    if (params.response_type !== 'code') {
      throw new OAuthError('unsupported_response_type', 400, 'Only response_type=code is supported.', via);
    }
    const challenge = typeof params.code_challenge === 'string' ? params.code_challenge : '';
    if (params.code_challenge_method !== 'S256' || !isValidCodeChallenge(challenge)) {
      throw new OAuthError('invalid_request', 400, 'PKCE with code_challenge_method=S256 is required.', via);
    }
    if (params.resource !== this.resource) {
      throw new OAuthError('invalid_target', 400, 'resource does not match this MCP server.', via);
    }
    const scope = resolveScope(typeof params.scope === 'string' ? params.scope : undefined);
    if (scope === null) throw new OAuthError('invalid_scope', 400, 'Only the home-erp:read scope exists.', via);

    return {
      clientId,
      clientName: client.clientName,
      redirectUri,
      state,
      codeChallenge: challenge,
      resource: this.resource,
      scope,
    };
  }

  /**
   * What the consent screen shows. Never a token. The household is the owner's session
   * household, the same one `decide` will grant: it never comes from the request.
   */
  async describe(params: AuthorizationParams, auth: AuthenticatedContext) {
    const request = await this.validateAuthorization(params);
    const household = await this.prisma.household.findUnique({ where: { id: auth.householdId }, select: { name: true } });
    if (!household) throw new OAuthError('access_denied', 403, 'The household of this session no longer exists.');
    return { clientName: request.clientName, scope: request.scope, householdName: household.name };
  }

  /**
   * The owner's decision. Approving issues a single-use code bound to this request;
   * denying returns the RFC 6749 error to the client. Either way the browser is sent back.
   */
  async decide(auth: AuthenticatedContext, params: AuthorizationParams, decision: 'approve' | 'deny'): Promise<string> {
    if (auth.apiReadOnly) throw new OAuthError('access_denied', 403, 'An API credential cannot authorize clients.');

    let request: ValidatedRequest;
    try {
      request = await this.validateAuthorization(params);
    } catch (error) {
      if (error instanceof OAuthError && error.viaRedirect) {
        return this.redirectWith(error.viaRedirect.redirectUri, {
          error: error.code,
          error_description: error.description,
          state: error.viaRedirect.state,
        });
      }
      throw error;
    }

    if (decision === 'deny') {
      return this.redirectWith(request.redirectUri, { error: 'access_denied', state: request.state });
    }

    const code = randomBytes(32).toString('base64url');
    await this.prisma.oAuthCode.create({
      data: {
        id: newId(),
        codeHash: hashToken(code),
        clientId: request.clientId,
        userId: auth.userId,
        householdId: auth.householdId,
        redirectUri: request.redirectUri,
        resource: request.resource,
        codeChallenge: request.codeChallenge,
        expiresAt: new Date(Date.now() + AUTHORIZATION_CODE_TTL_MS),
      },
    });
    return this.redirectWith(request.redirectUri, { code, state: request.state });
  }

  /** Token endpoint: `authorization_code` with PKCE, or `refresh_token` with rotation. */
  async token(form: Record<string, unknown>): Promise<TokenResponse> {
    const grantType = form.grant_type;
    if (grantType === 'authorization_code') return this.exchangeCode(form);
    if (grantType === 'refresh_token') return this.refresh(form);
    throw new OAuthError('unsupported_grant_type', 400, 'Unsupported grant_type.');
  }

  /** RFC 7009. Always succeeds from the caller's view, so it never reveals whether a token existed. */
  async revoke(token: unknown): Promise<void> {
    if (typeof token !== 'string' || token.length < 32) return;
    const hash = hashToken(token);
    const refresh = await this.prisma.oAuthRefreshToken.findUnique({ where: { tokenHash: hash }, select: { grantId: true } });
    if (refresh) return this.revokeGrant(refresh.grantId, 'client-revoked');
    const session = await this.prisma.session.findUnique({ where: { tokenHash: hash }, select: { oauthGrantId: true } });
    if (session?.oauthGrantId) await this.revokeGrant(session.oauthGrantId, 'client-revoked');
  }

  private async exchangeCode(form: Record<string, unknown>): Promise<TokenResponse> {
    const code = requiredString(form.code);
    const clientId = requiredString(form.client_id);
    const redirectUri = requiredString(form.redirect_uri);
    const verifier = requiredString(form.code_verifier);
    const resource = requiredString(form.resource);
    if (!isValidCodeVerifier(verifier)) throw invalidGrant();

    const row = await this.prisma.oAuthCode.findUnique({ where: { codeHash: hashToken(code) } });
    if (!row) throw invalidGrant();
    if (row.usedAt) {
      // A spent code coming back means it leaked: the grant it produced is revoked.
      if (row.grantId) await this.revokeGrant(row.grantId, 'code-reuse');
      throw invalidGrant();
    }
    if (row.expiresAt.getTime() < Date.now()) throw invalidGrant();
    if (
      row.clientId !== clientId ||
      row.redirectUri !== redirectUri ||
      row.resource !== resource ||
      !pkceS256Matches(verifier, row.codeChallenge)
    ) {
      throw invalidGrant();
    }

    const grantId = newId();
    const tokens = await this.prisma.$transaction(async (tx) => {
      // Shared lock on the client row: a concurrent removal (oauth-client CLI) waits for this
      // exchange, and a client already removed yields no grant at all (D-06).
      const client = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM core.oauth_clients WHERE "clientId" = ${clientId} FOR SHARE`;
      if (client.length !== 1) return null;
      const claimed = await tx.oAuthCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) return null;
      if (!(await activeMembership(tx, row.userId, row.householdId))) return null;

      await tx.oAuthGrant.create({
        data: { id: grantId, clientId, userId: row.userId, householdId: row.householdId },
      });
      await tx.oAuthCode.update({ where: { id: row.id }, data: { grantId } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: row.householdId,
          actorType: 'SYSTEM',
          actorId: row.userId,
          action: 'oauth.granted',
          entityType: 'OAuthGrant',
          entityId: grantId,
          reason: `MCP client authorized (read-only, ${ACCESS_TOKEN_TTL_MS / 60000} min per token).`,
        },
      });
      return this.issueTokens(tx, { grantId, clientId, userId: row.userId, householdId: row.householdId });
    });
    if (!tokens) throw invalidGrant();
    return tokens;
  }

  private async refresh(form: Record<string, unknown>): Promise<TokenResponse> {
    const refreshToken = requiredString(form.refresh_token);
    const clientId = requiredString(form.client_id);

    const row = await this.prisma.oAuthRefreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { grant: true },
    });
    if (!row || row.grant.clientId !== clientId) throw invalidGrant();
    if (row.usedAt) {
      // Rotation: a spent refresh token is back, so the grant is compromised.
      await this.revokeGrant(row.grantId, 'refresh-reuse');
      throw invalidGrant();
    }
    if (row.grant.revokedAt || row.expiresAt.getTime() < Date.now()) throw invalidGrant();

    const outcome = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.oAuthRefreshToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) return { kind: 'reuse' as const };
      const grant = row.grant;
      // Locks the grant until commit: a revocation that finished after the read above is seen
      // here, and one still to come waits and then ends the session issued below.
      const live = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM core.oauth_grants WHERE id = ${grant.id}::uuid AND "revokedAt" IS NULL FOR UPDATE`;
      if (live.length !== 1) return { kind: 'invalid' as const };
      if (!(await activeMembership(tx, grant.userId, grant.householdId))) return { kind: 'invalid' as const };

      await tx.session.updateMany({
        where: { oauthGrantId: grant.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const tokens = await this.issueTokens(tx, {
        grantId: grant.id,
        clientId: grant.clientId,
        userId: grant.userId,
        householdId: grant.householdId,
      });
      return { kind: 'ok' as const, tokens };
    });

    if (outcome.kind !== 'ok') {
      await this.revokeGrant(row.grantId, outcome.kind === 'reuse' ? 'refresh-reuse' : 'membership-ended');
      throw invalidGrant();
    }
    return outcome.tokens;
  }

  /** Ends the grant: its refresh tokens stop working and its access sessions end. Idempotent. */
  private async revokeGrant(grantId: string, reason: string): Promise<void> {
    const grant = await this.prisma.oAuthGrant.findUnique({ where: { id: grantId } });
    if (!grant || grant.revokedAt) return;
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.oAuthGrant.update({ where: { id: grantId }, data: { revokedAt: now } }),
      this.prisma.session.updateMany({ where: { oauthGrantId: grantId, revokedAt: null }, data: { revokedAt: now } }),
      this.prisma.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: grant.householdId,
          actorType: 'SYSTEM',
          action: 'oauth.revoked',
          entityType: 'OAuthGrant',
          entityId: grantId,
          reason: `OAuth grant revoked: ${reason}.`,
        },
      }),
    ]);
  }

  private async issueTokens(
    tx: Tx,
    input: { grantId: string; clientId: string; userId: string; householdId: string },
  ): Promise<TokenResponse> {
    const now = Date.now();
    const access = generateSessionToken();
    const refresh = generateSessionToken();
    await tx.session.create({
      data: {
        id: newId(),
        userId: input.userId,
        tokenHash: access.tokenHash,
        userAgent: `oauth:${input.clientId}`,
        expiresAt: new Date(now + ACCESS_TOKEN_TTL_MS),
        apiReadOnly: true,
        apiHouseholdId: input.householdId,
        oauthGrantId: input.grantId,
      },
    });
    await tx.oAuthRefreshToken.create({
      data: {
        id: newId(),
        grantId: input.grantId,
        tokenHash: refresh.tokenHash,
        expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS),
      },
    });
    return {
      access_token: access.token,
      token_type: 'Bearer',
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      refresh_token: refresh.token,
      scope: READ_SCOPE,
    };
  }

  private redirectWith(uri: string, params: Record<string, string | undefined>): string {
    const url = new URL(uri);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    // RFC 9207: the issuer travels with every authorization response.
    url.searchParams.set('iss', this.issuer);
    return url.toString();
  }
}

/** The user must still be active and still belong to the household the grant was made for. */
async function activeMembership(tx: Tx, userId: string, householdId: string): Promise<boolean> {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { isActive: true } });
  if (!user?.isActive) return false;
  const membership = await tx.householdMembership.findFirst({
    where: { userId, householdId, revokedAt: null },
    select: { id: true },
  });
  return membership !== null;
}

function requiredString(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new OAuthError('invalid_request', 400, 'A required parameter is missing.');
  }
  return value;
}

function invalidGrant(): OAuthError {
  return new OAuthError('invalid_grant', 400, 'The code or token is invalid, expired or already used.');
}
