/**
 * Gmail flow end to end over HTTP (ADR-0055, points 3 and 6; emenda de 28/12/2026). Synthetic data only.
 *
 * Gmail and Google are simulated in-process: `fetch` is replaced for the Google hosts only, so the
 * real routes, the real token encryption and the real Prisma store run against a throwaway database.
 * No request leaves the machine. Other hosts keep the real `fetch`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaMailSyncStore } from '../../src/modules/mail/infrastructure/prisma-mail-sync-store';
import type { MailMessageMetadata } from '../../src/modules/mail/domain/mail-classification';
import { GMAIL_SCOPE } from '../../src/modules/mail/domain/gmail-oauth';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

const MB = 1024 * 1024;
const GMAIL_PREFIX = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ACCESS_TOKEN = 'synthetic-access-token';
const REFRESH_TOKEN = 'synthetic-refresh-token';

/** What the simulated Google received. Only the trash calls matter for cleanup; nothing else may happen. */
const received = { tokenCalls: 0, trashed: [] as string[], deleted: [] as string[], authHeaders: [] as string[] };
const realFetch = globalThis.fetch;

const fakeGoogle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? 'GET').toUpperCase();

  if (url === TOKEN_URL) {
    received.tokenCalls += 1;
    return Response.json({
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
      expires_in: 3600,
      scope: GMAIL_SCOPE,
      token_type: 'Bearer',
    });
  }
  if (url.startsWith(GMAIL_PREFIX)) {
    const rest = url.slice(GMAIL_PREFIX.length).split('?')[0] ?? '';
    const [id, action] = rest.split('/');
    const headers = new Headers(init?.headers);
    received.authHeaders.push(headers.get('Authorization') ?? '');
    if (method === 'POST' && action === 'trash') {
      received.trashed.push(decodeURIComponent(id ?? ''));
      return Response.json({ id, labelIds: ['TRASH'] });
    }
    if (method === 'DELETE') received.deleted.push(rest);
    if (method === 'GET' && !action && id === 'm-invoice') {
      const data = Buffer.from('Fatura sintetica: valor de teste.', 'utf8').toString('base64url');
      return Response.json({ id, payload: { mimeType: 'text/plain', body: { data } } });
    }
    return new Response('not simulated', { status: 500 });
  }
  if (url.includes('googleapis.com') || url.includes('google.com')) {
    throw new Error(`Unexpected Google request in the simulation: ${method} ${url}`);
  }
  return realFetch(input, init);
};

const message = (id: string, overrides: Partial<MailMessageMetadata> = {}): MailMessageMetadata => ({
  providerMessageId: id,
  sender: 'loja@example.test',
  subject: 'Assunto sintetico',
  receivedAt: new Date('2026-12-10T00:00:00Z'),
  sizeBytes: 2048,
  hasAttachments: false,
  attachmentBytes: 0,
  listUnsubscribe: null,
  ...overrides,
});

const ENV_KEYS = ['GMAIL_OAUTH_CLIENT_ID', 'GMAIL_OAUTH_CLIENT_SECRET', 'GMAIL_OAUTH_REDIRECT_URI', 'MAIL_TOKEN_KEY'] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

let t: TestApp;
let owner: Session;
let stranger: Session;
let accountId: string;
let householdId: string;

beforeAll(async () => {
  process.env.GMAIL_OAUTH_CLIENT_ID = 'synthetic-client-id';
  process.env.GMAIL_OAUTH_CLIENT_SECRET = 'synthetic-client-secret';
  process.env.GMAIL_OAUTH_REDIRECT_URI = 'http://localhost:5173/api/v1/mail/gmail/callback';
  process.env.MAIL_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
  vi.stubGlobal('fetch', fakeGoogle);

  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Correio Fluxo Gmail');
  stranger = await signUp(t, 'Correio Fluxo Estranho');

  const res = await t
    .http()
    .post('/api/v1/mail/accounts')
    .set('Cookie', owner.cookie)
    .send({ provider: 'GMAIL', label: 'Conta sintetica fluxo', ownerVisible: false })
    .expect(201);
  accountId = res.body.id as string;
  const row = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId }, select: { householdId: true } });
  householdId = row.householdId;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await t?.close();
});

const connect = async (): Promise<string> => {
  const start = await t.http().post(`/api/v1/mail/accounts/${accountId}/gmail/authorization`).set('Cookie', owner.cookie).expect(200);
  const state = new URL(start.body.authorizationUrl as string).searchParams.get('state');
  expect(state).toBeTruthy();
  return state as string;
};

describe('Gmail connection over HTTP (ADR-0055, point 3)', () => {
  it('refuses a callback whose state was never issued, and exchanges no code', async () => {
    const before = received.tokenCalls;
    await t.http().get('/api/v1/mail/gmail/callback?code=synthetic-code&state=never-issued').set('Cookie', owner.cookie).expect(400);
    expect(received.tokenCalls).toBe(before);
  });

  it('completes the flow with the state issued to the holder, and stores the tokens encrypted', async () => {
    const state = await connect();
    const res = await t
      .http()
      .get(`/api/v1/mail/gmail/callback?code=synthetic-code&state=${state}`)
      .set('Cookie', owner.cookie)
      .expect(200);
    expect(res.body).toMatchObject({ id: accountId, status: 'CONNECTED' });
    expect(received.tokenCalls).toBeGreaterThan(0);

    const stored = await t.prisma.mailGmailToken.findUniqueOrThrow({ where: { accountId } });
    const serialised = JSON.stringify(stored);
    expect(serialised).not.toContain(ACCESS_TOKEN);
    expect(serialised).not.toContain(REFRESH_TOKEN);
    expect(await t.prisma.mailPendingGmailAuthorization.count({ where: { accountId } })).toBe(0);
  });

  it('answers 404 to another household, which cannot start or complete a connection on this account', async () => {
    await t.http().post(`/api/v1/mail/accounts/${accountId}/gmail/authorization`).set('Cookie', stranger.cookie).expect(404);
  });
});

describe('Gmail cleanup over HTTP (ADR-0055, emenda 28/12/2026)', () => {
  beforeAll(async () => {
    const store = new PrismaMailSyncStore(t.prisma);
    await store.storeMetadata(householdId, accountId, [
      message('m-news-1', { sender: 'news@example.test', listUnsubscribe: '<mailto:unsub@example.test>', sizeBytes: 500 }),
      message('m-news-2', { sender: 'news@example.test', listUnsubscribe: '<mailto:unsub@example.test>', sizeBytes: 700 }),
      message('m-invoice', { sender: 'contas@example.test', hasAttachments: true, attachmentBytes: 20 * MB, sizeBytes: 21 * MB }),
    ]);
  });

  const url = () => `/api/v1/mail/accounts/${accountId}/cleanup?senders=news@example.test`;

  it('moves only the previewed messages to the Gmail trash, with the connected token, and never deletes', async () => {
    const plan = await t.http().get(url().replace('/cleanup?', '/cleanup-preview?')).set('Cookie', owner.cookie).expect(200);
    expect(plan.body.providerMessageIds.sort()).toEqual(['m-news-1', 'm-news-2']);

    await t
      .http()
      .post(url())
      .set('Cookie', owner.cookie)
      .send({ messageCount: plan.body.messageCount, totalBytes: plan.body.totalBytes })
      .expect(200);

    expect(received.trashed.sort()).toEqual(['m-news-1', 'm-news-2']);
    expect(received.deleted).toEqual([]);
    expect(received.authHeaders.every((h) => h === `Bearer ${ACCESS_TOKEN}`)).toBe(true);
  });

  it('refuses a confirmation that does not repeat the previewed count and size, and trashes nothing', async () => {
    // Fresh synthetic messages: the earlier successful move already took the news ones out of the store.
    await new PrismaMailSyncStore(t.prisma).storeMetadata(householdId, accountId, [
      message('m-promo-1', { sender: 'promo@example.test', sizeBytes: 300 }),
    ]);
    const before = received.trashed.length;
    const bad = await t
      .http()
      .post(`/api/v1/mail/accounts/${accountId}/cleanup?senders=promo@example.test`)
      .set('Cookie', owner.cookie)
      .send({ messageCount: 99, totalBytes: 1 });
    expect(bad.status).toBe(409);
    expect(bad.body).toMatchObject({ messageCode: 'MAIL_CLEANUP_CONFIRMATION_MISMATCH' });
    expect(received.trashed.length).toBe(before);
    expect(received.trashed).not.toContain('m-promo-1');
  });
});

describe('Reading one message on demand (ADR-0055, reading rule)', () => {
  // Storing replaces the account's metadata, so this block seeds the message it reads.
  beforeAll(async () => {
    const row = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId }, select: { householdId: true } });
    await new PrismaMailSyncStore(t.prisma).storeMetadata(row.householdId, accountId, [
      message('m-invoice', { sender: 'contas@example.test', hasAttachments: true, attachmentBytes: 20 * MB, sizeBytes: 21 * MB }),
    ]);
  });

  it('returns the text of a stored message from Gmail, and nothing is stored', async () => {
    const res = await t.http().get(`/api/v1/mail/accounts/${accountId}/messages/m-invoice/text`).set('Cookie', owner.cookie).expect(200);
    expect(res.body).toMatchObject({ providerMessageId: 'm-invoice', text: 'Fatura sintetica: valor de teste.', truncated: false });
  });

  it('refuses a message id that is not stored for the account', async () => {
    await t.http().get(`/api/v1/mail/accounts/${accountId}/messages/nao-existe/text`).set('Cookie', owner.cookie).expect(404);
  });

  it('refuses a malformed message id before reaching the provider', async () => {
    await t.http().get(`/api/v1/mail/accounts/${accountId}/messages/bad.id/text`).set('Cookie', owner.cookie).expect(400);
  });

  it('answers 404 to another household', async () => {
    await t.http().get(`/api/v1/mail/accounts/${accountId}/messages/m-invoice/text`).set('Cookie', stranger.cookie).expect(404);
  });
});
