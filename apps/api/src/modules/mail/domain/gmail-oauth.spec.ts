import { describe, expect, it, vi } from 'vitest';
import {
  GMAIL_METADATA_SCOPE,
  buildGmailAuthorizationUrl,
  createOAuthState,
  createPkcePair,
  exchangeGmailCode,
  verifyOAuthState,
} from './gmail-oauth';

/** Synthetic client values only. No real Google client id or secret is used here (ADR-0055, point 9). */
const CLIENT_ID = 'synthetic-client-id.apps.example';
const CLIENT_SECRET = 'synthetic-client-secret';
const REDIRECT_URI = 'http://localhost:3000/api/v1/mail/oauth/gmail/callback';

describe('createPkcePair (ADR-0055, point 3)', () => {
  it('builds an S256 challenge from the verifier', () => {
    const pair = createPkcePair();
    expect(pair.method).toBe('S256');
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(pair.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pair.challenge).not.toBe(pair.verifier);
  });

  it('produces a different pair each time', () => {
    expect(createPkcePair().verifier).not.toBe(createPkcePair().verifier);
  });
});

describe('OAuth state', () => {
  it('creates an unguessable state and verifies it in constant time', () => {
    const state = createOAuthState();
    expect(state).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(verifyOAuthState(state, state)).toBe(true);
    expect(verifyOAuthState(state, createOAuthState())).toBe(false);
  });

  it('rejects an empty or missing received state', () => {
    const state = createOAuthState();
    expect(verifyOAuthState(state, '')).toBe(false);
    expect(verifyOAuthState(state, undefined)).toBe(false);
  });
});

describe('buildGmailAuthorizationUrl (ADR-0055, points 3 and default 3)', () => {
  const params = {
    clientId: CLIENT_ID,
    redirectUri: REDIRECT_URI,
    state: 'state-synthetic-value-0123456789',
    codeChallenge: 'challenge-synthetic-value-0123456789abc',
  };

  it('requests only the metadata scope, with PKCE and offline access', () => {
    const url = new URL(buildGmailAuthorizationUrl(params));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')).toBe(GMAIL_METADATA_SCOPE);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe(params.codeChallenge);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('state')).toBe(params.state);
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
  });

  it('never asks for the full mailbox scope', () => {
    expect(GMAIL_METADATA_SCOPE).toBe('https://www.googleapis.com/auth/gmail.metadata');
    expect(GMAIL_METADATA_SCOPE).not.toContain('gmail.modify');
    expect(GMAIL_METADATA_SCOPE).not.toContain('https://mail.google.com/');
  });

  it('refuses a redirect URI that is not https or localhost', () => {
    expect(() => buildGmailAuthorizationUrl({ ...params, redirectUri: 'http://example.test/cb' })).toThrow(/redirect/);
  });
});

describe('exchangeGmailCode (ADR-0055, point 3)', () => {
  const grant = {
    code: 'synthetic-code',
    codeVerifier: 'verifier-synthetic-value-0123456789abcdef',
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
  };

  it('posts the code with the verifier and returns the tokens', async () => {
    const post = vi.fn().mockResolvedValue({
      access_token: 'synthetic-access',
      refresh_token: 'synthetic-refresh',
      expires_in: 3600,
      scope: GMAIL_METADATA_SCOPE,
      token_type: 'Bearer',
    });

    const tokens = await exchangeGmailCode(grant, post);

    expect(post).toHaveBeenCalledWith(
      'https://oauth2.googleapis.com/token',
      expect.objectContaining({ code: 'synthetic-code', code_verifier: grant.codeVerifier, grant_type: 'authorization_code' }),
    );
    expect(tokens).toEqual({ accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', expiresInSeconds: 3600 });
  });

  it('rejects a grant whose scope is wider than the metadata scope', async () => {
    const post = vi.fn().mockResolvedValue({
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/gmail.modify',
      token_type: 'Bearer',
    });
    await expect(exchangeGmailCode(grant, post)).rejects.toThrow(/scope/);
  });

  it('rejects a response without a refresh token', async () => {
    const post = vi.fn().mockResolvedValue({ access_token: 'a', expires_in: 3600, scope: GMAIL_METADATA_SCOPE, token_type: 'Bearer' });
    await expect(exchangeGmailCode(grant, post)).rejects.toThrow(/refresh/);
  });

  it('does not leak the client secret in error messages', async () => {
    const post = vi.fn().mockRejectedValue(new Error('upstream failed'));
    const error = await exchangeGmailCode(grant, post).catch((e: unknown) => e);
    expect(String(error)).not.toContain(CLIENT_SECRET);
  });
});
