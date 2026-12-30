import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Gmail OAuth rules for the mail central (ADR-0055, points 3 and default 3). Pure functions over
 * URLs, PKCE and token responses: no HTTP client is created here. The caller injects the POST
 * function, so tests use a fake provider and no real Google credentials exist in the code.
 */

/**
 * Read, move to trash and send (ADR-0055, amendments of 28 and 30/12/2026). The only message the
 * application sends is a cancellation request the user confirmed. The scope does not allow permanent deletion, which needs the
 * full-access scope; that one is never requested. Bodies are read in memory to compute attachment sizes
 * and are never stored (ADR-0055, point 6, as amended).
 */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

const base64url = (bytes: Buffer): string => bytes.toString('base64url');

export interface PkcePair {
  verifier: string;
  challenge: string;
  method: 'S256';
}

export const createPkcePair = (): PkcePair => {
  const verifier = base64url(randomBytes(48));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  return { verifier, challenge, method: 'S256' };
};

export const createOAuthState = (): string => base64url(randomBytes(32));

export const verifyOAuthState = (expected: string, received: string | undefined): boolean => {
  if (!received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
};

const isAllowedRedirect = (redirectUri: string): boolean => {
  try {
    const url = new URL(redirectUri);
    return url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');
  } catch {
    return false;
  }
};

export interface GmailAuthorizationParams {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

export const buildGmailAuthorizationUrl = (params: GmailAuthorizationParams): string => {
  if (!isAllowedRedirect(params.redirectUri)) {
    throw new Error('OAuth redirect URI must be https or localhost');
  }
  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GMAIL_SCOPE);
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  return url.toString();
};

/** The provider no longer accepts the grant: revoked, expired, or issued to other credentials. */
export class GmailGrantRejectedError extends Error {
  constructor() {
    super('Gmail refused the grant');
    this.name = 'GmailGrantRejectedError';
  }
}

export interface GmailCodeGrant {
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GmailTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
}

export type OAuthPost = (url: string, body: Record<string, string>) => Promise<GmailTokenResponse>;

export interface GmailTokens {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

export const exchangeGmailCode = async (grant: GmailCodeGrant, post: OAuthPost): Promise<GmailTokens> => {
  let response: GmailTokenResponse;
  try {
    response = await post(TOKEN_ENDPOINT, {
      code: grant.code,
      code_verifier: grant.codeVerifier,
      client_id: grant.clientId,
      client_secret: grant.clientSecret,
      redirect_uri: grant.redirectUri,
      grant_type: 'authorization_code',
    });
  } catch {
    // Never rethrow the original error: it may echo request values, including the client secret.
    throw new Error('Gmail token exchange failed');
  }

  if (response.scope !== GMAIL_SCOPE) {
    throw new Error('Gmail grant scope does not match the requested scope');
  }
  if (!response.access_token || !response.refresh_token || typeof response.expires_in !== 'number') {
    throw new Error('Gmail token response is missing a refresh token or expiry');
  }

  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    expiresInSeconds: response.expires_in,
  };
};

export interface GmailRefreshGrant {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}

export interface GmailRefreshedTokens {
  accessToken: string;
  /** Present only when the provider rotates the refresh token. */
  refreshToken: string | null;
  expiresInSeconds: number;
}

/** Refreshes the access token (ADR-0055, point 3). Errors carry no provider or request details. */
export const refreshGmailAccessToken = async (grant: GmailRefreshGrant, post: OAuthPost): Promise<GmailRefreshedTokens> => {
  let response: GmailTokenResponse;
  try {
    response = await post(TOKEN_ENDPOINT, {
      refresh_token: grant.refreshToken,
      client_id: grant.clientId,
      client_secret: grant.clientSecret,
      grant_type: 'refresh_token',
    });
  } catch (error) {
    if (error instanceof GmailGrantRejectedError) throw error;
    // Never rethrow any other error: it may echo request values, including the refresh token.
    throw new Error('Gmail token refresh failed');
  }

  if (response.scope !== undefined && response.scope !== GMAIL_SCOPE) {
    throw new Error('Gmail grant scope does not match the requested scope');
  }
  if (!response.access_token || typeof response.expires_in !== 'number') {
    throw new Error('Gmail token refresh response is missing the access token or expiry');
  }

  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token ?? null,
    expiresInSeconds: response.expires_in,
  };
};
