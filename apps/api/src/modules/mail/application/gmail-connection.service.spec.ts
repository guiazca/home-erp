import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decryptToken } from '../../../platform/credentials/token-cipher';
import { GMAIL_SCOPE, type GmailTokenResponse } from '../domain/gmail-oauth';
import type { MailActor } from '../domain/mail-access';
import { InMemoryMailAccountsRepository } from './in-memory-mail-accounts-repository';
import { InMemoryGmailConnectionStores } from './in-memory-gmail-connection';
import { GmailConnectionService, type GmailConnectionDeps } from './gmail-connection.service';
import { MailAccountsError } from './mail-accounts.service';

/** Synthetic identifiers and a fake provider only (ADR-0055, point 6). No real Google account or credential. */
const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const HOUSE_B = '0190b0a0-0000-7000-8000-00000000000b';
const TITULAR = '0190b0a0-0000-7000-8000-000000000001';
const OTHER_MEMBER = '0190b0a0-0000-7000-8000-000000000002';
const OWNER = '0190b0a0-0000-7000-8000-000000000003';
const ACCOUNT_ID = 'acc-1';
const NOW = new Date('2026-12-26T10:00:00Z');
const KEY = randomBytes(32);

const actor = (householdId: string, role: string, personId: string | null): MailActor => ({ householdId, role, personId });
const titular = actor(HOUSE_A, 'MEMBER', TITULAR);
const otherMember = actor(HOUSE_A, 'MEMBER', OTHER_MEMBER);
const owner = actor(HOUSE_A, 'OWNER', OWNER);
const foreignTitular = actor(HOUSE_B, 'MEMBER', TITULAR);

const GRANT: GmailTokenResponse = {
  access_token: 'fake-access-token',
  refresh_token: 'fake-refresh-token',
  expires_in: 3600,
  scope: GMAIL_SCOPE,
  token_type: 'Bearer',
};

interface Harness {
  service: GmailConnectionService;
  repo: InMemoryMailAccountsRepository;
  stores: InMemoryGmailConnectionStores;
  posts: Array<{ url: string; body: Record<string, string> }>;
  syncs: Array<[string, string]>;
  setNow: (d: Date) => void;
}

function setup(overrides: { post?: GmailConnectionDeps['post']; ownerVisible?: boolean } = {}): Harness {
  const repo = new InMemoryMailAccountsRepository();
  const stores = new InMemoryGmailConnectionStores();
  const posts: Harness['posts'] = [];
  const syncs: Harness['syncs'] = [];
  let clock = NOW;
  void repo.insert({
    id: ACCOUNT_ID,
    householdId: HOUSE_A,
    holderPersonId: TITULAR,
    provider: 'GMAIL',
    label: 'Pessoal',
    providerAccountRef: null,
    status: 'CONNECTED',
    ownerVisible: overrides.ownerVisible ?? false,
    holderActive: true,
    connectedAt: NOW,
    disconnectedAt: null,
    authorized: true,
    lastSyncedAt: null,
    lastSyncError: null,
  });
  const service = new GmailConnectionService({
    accounts: repo,
    pending: stores.pending,
    tokens: stores.tokens,
    audit: { recordChange: () => undefined },
    sync: { request: (householdId, accountId) => Promise.resolve(void syncs.push([householdId, accountId])) },
    now: () => clock,
    tokenKey: KEY,
    client: { clientId: 'fake-client-id', clientSecret: 'fake-client-secret', redirectUri: 'http://localhost:3000/cb' },
    post:
      overrides.post ??
      ((url, body) => {
        posts.push({ url, body });
        return Promise.resolve(GRANT);
      }),
  });
  return { service, repo, stores, posts, syncs, setNow: (d) => (clock = d) };
}

const startFor = async (h: Harness, who: MailActor = titular) => {
  const { authorizationUrl } = await h.service.start(who, ACCOUNT_ID);
  return new URL(authorizationUrl).searchParams.get('state') as string;
};

describe('GmailConnectionService.start', () => {
  it('returns a Gmail authorization URL with read-only scope, PKCE and state, and no secret', async () => {
    const h = setup();
    const { authorizationUrl } = await h.service.start(titular, ACCOUNT_ID);
    const url = new URL(authorizationUrl);

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')).toBe(GMAIL_SCOPE);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(authorizationUrl).not.toContain('fake-client-secret');
  });

  it('refuses an account the actor does not hold (OWNER with owner_visible cannot connect it)', async () => {
    const h = setup({ ownerVisible: true });
    await expect(h.service.start(owner, ACCOUNT_ID)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_FORBIDDEN' });
    await expect(h.service.start(otherMember, ACCOUNT_ID)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_FORBIDDEN' });
  });

  it('reports another household account as not found (isolation)', async () => {
    const h = setup();
    await expect(h.service.start(foreignTitular, ACCOUNT_ID)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_NOT_FOUND' });
  });

  it('refuses a disconnected account', async () => {
    const h = setup();
    await h.repo.update(HOUSE_A, ACCOUNT_ID, { status: 'DISCONNECTED', disconnectedAt: NOW });
    await expect(h.service.start(titular, ACCOUNT_ID)).rejects.toMatchObject({ code: 'MAIL_ACCOUNT_FORBIDDEN' });
  });
});

describe('GmailConnectionService.complete', () => {
  it('exchanges the code with the PKCE verifier and stores tokens encrypted, not in plain text', async () => {
    const h = setup();
    const state = await startFor(h);
    const view = await h.service.complete(titular, { state, code: 'fake-code' });

    expect(h.posts).toHaveLength(1);
    const sent = h.posts[0]?.body;
    expect(sent).toMatchObject({ code: 'fake-code', grant_type: 'authorization_code', client_id: 'fake-client-id' });
    expect(sent?.code_verifier).toBeTruthy();

    const stored = h.stores.tokens.get(HOUSE_A, ACCOUNT_ID);
    expect(stored).toBeDefined();
    expect(stored?.accessCipher).not.toContain('fake-access-token');
    expect(stored?.refreshCipher).not.toContain('fake-refresh-token');
    expect(decryptToken(stored!.accessCipher, KEY)).toBe('fake-access-token');
    expect(decryptToken(stored!.refreshCipher, KEY)).toBe('fake-refresh-token');
    expect(stored?.expiresAt.toISOString()).toBe(new Date(NOW.getTime() + 3600 * 1000).toISOString());

    expect(JSON.stringify(view)).not.toContain('fake-');
    expect(view).toMatchObject({ id: ACCOUNT_ID, status: 'CONNECTED' });
  });

  it('rejects an unknown state and does not call the provider', async () => {
    const h = setup();
    await startFor(h);
    await expect(h.service.complete(titular, { state: 'forged', code: 'x' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_STATE_INVALID',
    });
    expect(h.posts).toHaveLength(0);
  });

  it('consumes the state so it cannot be replayed', async () => {
    const h = setup();
    const state = await startFor(h);
    await h.service.complete(titular, { state, code: 'fake-code' });
    await expect(h.service.complete(titular, { state, code: 'fake-code' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_STATE_INVALID',
    });
  });

  it('rejects a state that has expired (10 minutes)', async () => {
    const h = setup();
    const state = await startFor(h);
    h.setNow(new Date(NOW.getTime() + 11 * 60 * 1000));
    await expect(h.service.complete(titular, { state, code: 'fake-code' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_STATE_INVALID',
    });
  });

  it('rejects a state started by someone else, even inside the same household', async () => {
    const h = setup();
    const state = await startFor(h);
    await expect(h.service.complete(otherMember, { state, code: 'fake-code' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_STATE_INVALID',
    });
    await expect(h.service.complete(owner, { state, code: 'fake-code' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_STATE_INVALID',
    });
    expect(h.posts).toHaveLength(0);
  });

  it('rejects a state from another household (isolation)', async () => {
    const h = setup();
    const state = await startFor(h);
    await expect(h.service.complete(foreignTitular, { state, code: 'fake-code' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_STATE_INVALID',
    });
    expect(h.stores.tokens.get(HOUSE_A, ACCOUNT_ID)).toBeUndefined();
  });

  it('fails with a generic error when the provider fails, and stores nothing', async () => {
    const h = setup({
      post: () => Promise.reject(new Error('upstream echoed fake-client-secret')),
    });
    const state = await startFor(h);
    const error = await h.service.complete(titular, { state, code: 'fake-code' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailAccountsError);
    expect((error as MailAccountsError).code).toBe('MAIL_OAUTH_EXCHANGE_FAILED');
    expect((error as Error).message).not.toContain('fake-client-secret');
    expect(h.stores.tokens.get(HOUSE_A, ACCOUNT_ID)).toBeUndefined();
  });

  it('does not store tokens when the grant has a different scope', async () => {
    const h = setup({ post: () => Promise.resolve({ ...GRANT, scope: 'https://mail.google.com/' }) });
    const state = await startFor(h);
    await expect(h.service.complete(titular, { state, code: 'fake-code' })).rejects.toMatchObject({
      code: 'MAIL_OAUTH_EXCHANGE_FAILED',
    });
    expect(h.stores.tokens.get(HOUSE_A, ACCOUNT_ID)).toBeUndefined();
  });
});

describe('Gmail connection messages', () => {
  it.each(['MAIL_OAUTH_STATE_INVALID', 'MAIL_OAUTH_EXCHANGE_FAILED'])('has a Portuguese text for %s', (code) => {
    const file = join(__dirname, '../../../../../../packages/i18n/locales/pt-PT/errors-mail.json');
    const texts = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    expect(texts[code]).toBeTruthy();
  });
});
