import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { decryptToken, encryptToken } from '../../../platform/credentials/token-cipher';
import { GMAIL_SCOPE, GmailGrantRejectedError, type GmailTokenResponse } from '../domain/gmail-oauth';
import { InMemoryGmailConnectionStores } from './in-memory-gmail-connection';
import { GmailAccessTokenService, type GmailAccessTokenDeps } from './gmail-access-token.service';
import { MailAccountsError } from './mail-accounts.service';

/** Synthetic identifiers and a fake provider only (ADR-0055, point 6). No real Google account or credential. */
const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const ACCOUNT_ID = 'acc-1';
const NOW = new Date('2026-12-27T10:00:00Z');
const KEY = randomBytes(32);

const STORED_ACCESS = 'stored-access-token';
const STORED_REFRESH = 'stored-refresh-token';

interface Harness {
  service: GmailAccessTokenService;
  stores: InMemoryGmailConnectionStores;
  posts: Array<{ url: string; body: Record<string, string> }>;
  setNow: (d: Date) => void;
}

function setup(overrides: { post?: GmailAccessTokenDeps['post']; expiresAt?: Date } = {}): Harness {
  const stores = new InMemoryGmailConnectionStores();
  const posts: Harness['posts'] = [];
  let clock = NOW;
  void stores.tokens.save(HOUSE_A, ACCOUNT_ID, {
    accessCipher: encryptToken(STORED_ACCESS, KEY),
    refreshCipher: encryptToken(STORED_REFRESH, KEY),
    expiresAt: overrides.expiresAt ?? new Date(NOW.getTime() + 60 * 60 * 1000),
  });
  const refreshed: GmailTokenResponse = {
    access_token: 'fresco',
    expires_in: 3600,
    scope: GMAIL_SCOPE,
    token_type: 'Bearer',
  };
  const service = new GmailAccessTokenService({
    tokens: stores.tokens,
    now: () => clock,
    tokenKey: KEY,
    client: { clientId: 'fake-client-id', clientSecret: 'fake-client-secret' },
    post:
      overrides.post ??
      ((url, body) => {
        posts.push({ url, body });
        return Promise.resolve(refreshed);
      }),
  });
  return { service, stores, posts, setNow: (d) => (clock = d) };
}

const expiredAt = () => new Date(NOW.getTime() - 1000);

describe('GmailAccessTokenService', () => {
  it('returns the stored access token without calling the provider while it is still valid', async () => {
    const h = setup();

    await expect(h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).resolves.toBe(STORED_ACCESS);
    expect(h.posts).toHaveLength(0);
  });

  it('refreshes the access token with the decrypted refresh token when it is expired', async () => {
    const h = setup({ expiresAt: expiredAt() });

    await expect(h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).resolves.toBe('fresco');
    expect(h.posts).toHaveLength(1);
    expect(h.posts[0]?.body).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: STORED_REFRESH,
      client_id: 'fake-client-id',
      client_secret: 'fake-client-secret',
    });
  });

  it('refreshes when the token expires within the safety margin', async () => {
    const h = setup({ expiresAt: new Date(NOW.getTime() + 30 * 1000) });

    await expect(h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).resolves.toBe('fresco');
    expect(h.posts).toHaveLength(1);
  });

  it('stores the new access token encrypted, keeping the refresh token when the provider does not rotate it', async () => {
    const h = setup({ expiresAt: expiredAt() });

    await h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID);

    const saved = h.stores.tokens.get(HOUSE_A, ACCOUNT_ID);
    expect(saved).toBeDefined();
    expect(saved?.accessCipher).not.toContain('fresco');
    expect(decryptToken(saved?.accessCipher ?? '', KEY)).toBe('fresco');
    expect(decryptToken(saved?.refreshCipher ?? '', KEY)).toBe(STORED_REFRESH);
    expect(saved?.expiresAt.getTime()).toBe(NOW.getTime() + 3600 * 1000);
  });

  it('replaces the refresh token when the provider rotates it', async () => {
    const h = setup({
      expiresAt: expiredAt(),
      post: () =>
        Promise.resolve({
          access_token: 'fresco',
          refresh_token: 'rodado',
          expires_in: 3600,
          scope: GMAIL_SCOPE,
        }),
    });

    await h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID);

    const saved = h.stores.tokens.get(HOUSE_A, ACCOUNT_ID);
    expect(decryptToken(saved?.refreshCipher ?? '', KEY)).toBe('rodado');
  });

  it('reports a missing connection with a stable code when no tokens are stored for the household', async () => {
    const h = setup();

    const error = await h.service.accessTokenFor(HOUSE_B, ACCOUNT_ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailAccountsError);
    expect((error as MailAccountsError).code).toBe('MAIL_ACCOUNT_NOT_FOUND');
  });

  it('fails closed with a stable code when the provider refuses the refresh, without echoing its details', async () => {
    const h = setup({
      expiresAt: expiredAt(),
      post: () => Promise.reject(new Error(`refused for ${STORED_REFRESH} and fake-client-secret`)),
    });

    const error = await h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailAccountsError);
    expect((error as MailAccountsError).code).toBe('MAIL_OAUTH_EXCHANGE_FAILED');
    expect((error as Error).message).not.toContain(STORED_REFRESH);
    expect((error as Error).message).not.toContain('fake-client-secret');
  });

  it('keeps the stored tokens unchanged when the refresh fails', async () => {
    const h = setup({ expiresAt: expiredAt(), post: () => Promise.reject(new Error('down')) });

    await h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID).catch(() => undefined);

    const saved = h.stores.tokens.get(HOUSE_A, ACCOUNT_ID);
    expect(decryptToken(saved?.accessCipher ?? '', KEY)).toBe(STORED_ACCESS);
  });

  it('rejects a refresh answer without an access token or with a different scope', async () => {
    const missingAccess = setup({
      expiresAt: expiredAt(),
      post: () => Promise.resolve({ expires_in: 3600, scope: GMAIL_SCOPE }),
    });
    const wrongScope = setup({
      expiresAt: expiredAt(),
      post: () => Promise.resolve({ access_token: 'x', expires_in: 3600, scope: 'https://mail.google.com/' }),
    });

    await expect(missingAccess.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).rejects.toMatchObject({
      code: 'MAIL_OAUTH_EXCHANGE_FAILED',
    });
    await expect(wrongScope.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).rejects.toMatchObject({
      code: 'MAIL_OAUTH_EXCHANGE_FAILED',
    });
  });

  it('asks for a new authorization when Google no longer accepts the grant', async () => {
    const h = setup({ expiresAt: expiredAt(), post: () => Promise.reject(new GmailGrantRejectedError()) });

    await expect(h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).rejects.toMatchObject({ code: 'MAIL_GMAIL_RECONNECT' });
  });

  it('asks for a new authorization when this instance key cannot open the stored token', async () => {
    const h = setup();
    await h.stores.tokens.save(HOUSE_A, ACCOUNT_ID, {
      accessCipher: encryptToken('x', Buffer.alloc(32, 9)),
      refreshCipher: encryptToken('y', Buffer.alloc(32, 9)),
      expiresAt: new Date(Date.now() + 1e12),
    });

    await expect(h.service.accessTokenFor(HOUSE_A, ACCOUNT_ID)).rejects.toMatchObject({ code: 'MAIL_GMAIL_RECONNECT' });
  });
});
