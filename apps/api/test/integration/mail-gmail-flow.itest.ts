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
import { MailSyncScheduler } from '../../src/modules/mail/jobs/mail-sync.scheduler';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

const MB = 1024 * 1024;
const GMAIL_PREFIX = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ACCESS_TOKEN = 'fake-access-token';
const REFRESH_TOKEN = 'fake-refresh-token';

/** What the simulated Google received. Only the trash calls matter for cleanup; nothing else may happen. */
const received = { tokenCalls: 0, trashed: [] as string[], deleted: [] as string[], sent: [] as string[], authHeaders: [] as string[] };
const realFetch = globalThis.fetch;

/** The simulated mailbox, newest first, and how Gmail answers the next reads. */
const mailbox: string[] = [];
const reads: string[] = [];
/** When a simulated message arrived, when it is not the default old date. */
const receivedAt: Record<string, string> = {};
let gmailFailure: Response | null = null;
let grantRevoked = false;

const fakeGoogle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? 'GET').toUpperCase();

  if (url === TOKEN_URL) {
    received.tokenCalls += 1;
    if (grantRevoked) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    return Response.json({
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
      expires_in: 3600,
      scope: GMAIL_SCOPE,
      token_type: 'Bearer',
    });
  }
  if (gmailFailure && url.startsWith('https://gmail.googleapis.com/')) return gmailFailure.clone();
  if (url === 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress') {
    return Response.json({ emailAddress: 'pessoa@example.test' });
  }
  if (url.startsWith(`${GMAIL_PREFIX.slice(0, -1)}?`)) return Response.json({ messages: mailbox.map((id) => ({ id })) });
  if (url === `${GMAIL_PREFIX}send` && method === 'POST') {
    const { raw } = JSON.parse(init?.body as string) as { raw: string };
    received.sent.push(Buffer.from(raw, 'base64url').toString('utf8'));
    return Response.json({ id: 'sent-1', labelIds: ['SENT'] });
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
    if (method === 'GET' && !action && id && mailbox.includes(id)) {
      reads.push(id);
      return Response.json({
        id,
        internalDate: receivedAt[id] ?? '1765324800000',
        sizeEstimate: 2048,
        payload: {
          headers: [
            { name: 'From', value: 'Loja <loja@example.test>' },
            { name: 'Subject', value: `Assunto ${id}` },
          ],
        },
      });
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

const ENV_KEYS = [
  'GMAIL_OAUTH_CLIENT_ID',
  'GMAIL_OAUTH_CLIENT_SECRET',
  'GMAIL_OAUTH_REDIRECT_URI',
  'MAIL_TOKEN_KEY',
  'MAIL_UNSUBSCRIBE_ENABLED',
] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

let t: TestApp;
let owner: Session;
let stranger: Session;
let accountId: string;
let householdId: string;

beforeAll(async () => {
  process.env.GMAIL_OAUTH_CLIENT_ID = 'synthetic-client-id';
  process.env.GMAIL_OAUTH_CLIENT_SECRET = 'fake-client-secret';
  process.env.GMAIL_OAUTH_REDIRECT_URI = 'http://localhost:5173/api/v1/mail/gmail/callback';
  process.env.MAIL_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
  process.env.MAIL_UNSUBSCRIBE_ENABLED = 'true';
  vi.stubGlobal('fetch', fakeGoogle);

  t = await startApp();
  // The passes run when the tests ask for them, not on the timer.
  t.app.get(MailSyncScheduler).onApplicationShutdown();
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
  const callback = (query: string, session = owner) => t.http().get(`/api/v1/mail/gmail/callback?${query}`).set('Cookie', session.cookie);

  it('goes back to the mail screen, exchanging no code, when the state was never issued or the consent was refused', async () => {
    const before = received.tokenCalls;
    await callback('code=fake-code&state=never-issued').expect(302).expect('Location', '/correio?gmail=expirado');
    await callback('error=access_denied&state=whatever').expect(302).expect('Location', '/correio?gmail=cancelado');
    expect(received.tokenCalls).toBe(before);
  });

  it('does not let another household use the state issued to the holder', async () => {
    const state = await connect();
    await callback(`code=fake-code&state=${state}`, stranger).expect(302).expect('Location', '/correio?gmail=expirado');
    expect(await t.prisma.mailGmailToken.count({ where: { accountId } })).toBe(0);
  });

  it('says the account still has to be authorized, and refuses to read it', async () => {
    const list = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    expect(list.body).toMatchObject({
      gmailConfigured: true,
      accounts: [{ id: accountId, isHolder: true, authorized: false, syncing: false }],
    });
    const res = await t.http().post(`/api/v1/mail/accounts/${accountId}/sync`).set('Cookie', owner.cookie).expect(409);
    expect(res.body).toMatchObject({ messageCode: 'MAIL_ACCOUNT_NOT_AUTHORIZED' });
  });

  it('completes the flow with the state issued to the holder, and stores the tokens encrypted', async () => {
    const state = await connect();
    await callback(`code=fake-code&state=${state}`).expect(302).expect('Location', '/correio?gmail=ligado');
    expect(received.tokenCalls).toBeGreaterThan(0);

    const stored = await t.prisma.mailGmailToken.findUniqueOrThrow({ where: { accountId } });
    const serialised = JSON.stringify(stored);
    expect(serialised).not.toContain(ACCESS_TOKEN);
    expect(serialised).not.toContain(REFRESH_TOKEN);
    expect(await t.prisma.mailPendingGmailAuthorization.count({ where: { state } })).toBe(0);
  });

  it('answers 404 to another household, which cannot start or complete a connection on this account', async () => {
    await t.http().post(`/api/v1/mail/accounts/${accountId}/gmail/authorization`).set('Cookie', stranger.cookie).expect(404);
  });
});

describe('Background read of the mailbox (ADR-0011, ADR-0055)', () => {
  const runPass = () => t.app.get(MailSyncScheduler).run();
  const view = async () => {
    const res = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    return (res.body as { accounts: Record<string, unknown>[] }).accounts.find((a) => a.id === accountId);
  };
  const requestSync = (session = owner) => t.http().post(`/api/v1/mail/accounts/${accountId}/sync`).set('Cookie', session.cookie);
  const storedIds = async () =>
    (await t.prisma.mailMessageMetadata.findMany({ where: { householdId, accountId } })).map((m) => m.providerMessageId).sort();

  afterAll(async () => {
    gmailFailure = null;
    await t.prisma.mailMessageMetadata.deleteMany({ where: { accountId } });
    await t.prisma.backgroundJob.deleteMany({ where: { householdId, kind: 'mail.sync' } });
  });

  it('reads the mailbox right after the connection, and leaves the jobs of other applications alone', async () => {
    const other = await t.prisma.backgroundJob.create({
      data: { id: '0190b0a0-0000-7000-8000-0000000000f1', householdId, kind: 'other-app.job', payload: {}, runAfter: new Date(0) },
    });
    mailbox.push('s2', 's1');
    expect(await view()).toMatchObject({ authorized: true, syncing: true, lastSyncedAt: null });

    await runPass();

    expect(await storedIds()).toEqual(['s1', 's2']);
    expect(await view()).toMatchObject({ syncing: false, syncError: null, providerAccountRef: 'pessoa@example.test' });
    expect((await view())?.lastSyncedAt).toEqual(expect.any(String));
    const untouched = await t.prisma.backgroundJob.findUniqueOrThrow({ where: { id: other.id } });
    expect(untouched).toMatchObject({ status: 'queued', attempts: 0 });
    await t.prisma.backgroundJob.delete({ where: { id: other.id } });
  });

  it('asked again, reads only the new messages; asking twice leaves one read waiting', async () => {
    mailbox.splice(0, 2, 's3', 's2');
    reads.length = 0;
    await requestSync().expect(202);
    const second = await requestSync().expect(202);
    expect(second.body).toMatchObject({ id: accountId, syncing: true });
    expect(await t.prisma.backgroundJob.count({ where: { householdId, kind: 'mail.sync', status: 'queued' } })).toBe(1);

    await runPass();

    expect(reads).toEqual(['s3']);
    expect(await storedIds()).toEqual(['s2', 's3']);
  });

  it('is not found for another household, which queues nothing', async () => {
    await requestSync(stranger).expect(404);
    expect(await t.prisma.backgroundJob.count({ where: { kind: 'mail.sync', status: 'queued' } })).toBe(0);
  });

  it('waits a minute when Gmail asks to slow down, without showing a failure', async () => {
    gmailFailure = Response.json({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }, { status: 403 });
    await requestSync().expect(202);
    await runPass();
    const job = await t.prisma.backgroundJob.findFirstOrThrow({ where: { householdId, kind: 'mail.sync', status: 'queued' } });
    expect(job.attempts).toBe(0);
    expect(job.runAfter.getTime()).toBeGreaterThan(Date.now() + 30_000);
    expect(await view()).toMatchObject({ syncing: true, syncError: null });
    gmailFailure = null;
  });

  it('finishes a read that a restart left half way', async () => {
    await t.prisma.backgroundJob.updateMany({
      where: { householdId, kind: 'mail.sync', status: 'queued' },
      data: { status: 'running', startedAt: new Date(Date.now() - 1000), attempts: 1 },
    });
    await runPass();
    expect(await view()).toMatchObject({ syncing: false, syncError: null });
  });

  it('asks the holder to connect again when Google revoked the grant, keeps what it had, and stops trying', async () => {
    grantRevoked = true;
    await t.prisma.mailGmailToken.update({ where: { accountId }, data: { expiresAt: new Date(0) } });
    await requestSync().expect(202);
    await runPass();
    await t.prisma.mailAccount.update({ where: { id: accountId }, data: { lastSyncAttemptAt: new Date(0) } });
    await runPass();
    expect(await view()).toMatchObject({ syncing: false, syncError: 'RECONNECT' });
    expect(await storedIds()).toEqual(['s2', 's3']);

    grantRevoked = false;
    const state = await connect();
    await t.http().get(`/api/v1/mail/gmail/callback?code=fake-code&state=${state}`).set('Cookie', owner.cookie).expect(302);
    await runPass();
    expect(await view()).toMatchObject({ syncing: false, syncError: null });
  });

  it('reads an account again by itself once its last read is old', async () => {
    mailbox.unshift('s4');
    await runPass();
    expect(await storedIds()).not.toContain('s4');
    await t.prisma.mailAccount.update({ where: { id: accountId }, data: { lastSyncAttemptAt: new Date(0) } });
    await runPass();
    expect(await storedIds()).toContain('s4');
  });

  it('reads nothing while the application is switched off', async () => {
    await requestSync().expect(202);
    reads.length = 0;
    mailbox.unshift('s5');
    await t.prisma.appInstallation.update({ where: { key: 'mail' }, data: { active: false } });
    await runPass();
    await t.prisma.appInstallation.update({ where: { key: 'mail' }, data: { active: true } });
    expect(reads).toEqual([]);
  });
});

describe('Gmail cleanup over HTTP (ADR-0055, emenda 28/12/2026)', () => {
  beforeAll(async () => {
    const store = new PrismaMailSyncStore(t.prisma);
    await store.addMetadata(householdId, accountId, [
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
    await new PrismaMailSyncStore(t.prisma).addMetadata(householdId, accountId, [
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
  beforeAll(async () => {
    const row = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId }, select: { householdId: true } });
    await new PrismaMailSyncStore(t.prisma).addMetadata(row.householdId, accountId, [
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

describe('Cancelling by e-mail and blocking (ADR-0055, emenda de 30/12/2026)', () => {
  const base = () => `/api/v1/mail/accounts/${accountId}`;
  const LIST = 'lista@example.test';
  const SHOP = 'loja@example.test';
  const runPass = () => t.app.get(MailSyncScheduler).run();
  const blockedRows = () => t.prisma.mailBlockedSender.findMany({ where: { householdId, accountId } });

  it('sends the message the sender asks for, from the mailbox, only after the address is confirmed', async () => {
    await new PrismaMailSyncStore(t.prisma).addMetadata(householdId, accountId, [
      message('m-list', { sender: LIST, listUnsubscribe: '<mailto:sair@example.test?subject=stop%2042>, <https://example.test/u>' }),
    ]);
    const preview = await t.http().get(`${base()}/unsubscribe-preview?sender=${LIST}`).set('Cookie', owner.cookie).expect(200);
    expect(preview.body.target).toMatchObject({ kind: 'mailto', address: 'sair@example.test', pageUrl: 'https://example.test/u' });
    const confirm = (body: object, session = owner) =>
      t.http().post(`${base()}/unsubscribe?sender=${LIST}`).set('Cookie', session.cookie).send(body);

    await confirm({ sender: LIST, basedOnMessageCount: 1, address: 'outro@example.test' }).expect(409);
    await confirm({ sender: LIST, basedOnMessageCount: 1, address: 'sair@example.test', host: 'example.test' }).expect(400);
    await confirm({ sender: LIST, basedOnMessageCount: 1, address: 'sair@example.test' }, stranger).expect(404);
    expect(received.sent).toEqual([]);

    const done = await confirm({ sender: LIST, basedOnMessageCount: 1, address: 'sair@example.test' }).expect(200);
    expect(done.body).toEqual({ requested: true, method: 'EMAIL' });
    expect(received.sent).toHaveLength(1);
    expect(received.sent[0]).toMatch(/^To: sair@example\.test\r\nSubject: stop 42\r\n/);
  });

  it('moves only what a blocked sender writes after the block, and stops once unblocked', async () => {
    await t.http().post(`${base()}/blocked-senders`).set('Cookie', owner.cookie).send({ sender: 'Loja@example.test' }).expect(204);
    await t.http().post(`${base()}/blocked-senders`).set('Cookie', owner.cookie).send({ sender: SHOP }).expect(204);
    const list = await t.http().get(`${base()}/blocked-senders`).set('Cookie', owner.cookie).expect(200);
    expect(list.body).toEqual({ senders: [{ sender: SHOP, blockedAt: expect.any(String) }] });

    received.trashed.length = 0;
    receivedAt['b-new'] = String(Date.now() + 1000);
    mailbox.splice(0, mailbox.length, 'b-new', 'b-old');
    // Twenty minutes since the last read: too soon for an account without blocks, due for this one.
    await t.prisma.mailAccount.update({ where: { id: accountId }, data: { lastSyncAttemptAt: new Date(Date.now() - 20 * 60_000) } });
    await runPass();

    expect(received.trashed).toEqual(['b-new']);
    expect((await t.prisma.mailMessageMetadata.findMany({ where: { accountId } })).map((m) => m.providerMessageId)).toEqual(['b-old']);
    const audit = await t.prisma.auditEvent.findFirstOrThrow({
      where: { householdId, actorType: 'RULE', action: 'MAIL_MESSAGES_TRASHED' },
    });
    expect(audit).toMatchObject({ actorId: null, changes: { trashedCount: 1 } });

    await t.http().delete(`${base()}/blocked-senders?sender=${SHOP}`).set('Cookie', owner.cookie).expect(204);
    await t.prisma.mailAccount.update({ where: { id: accountId }, data: { lastSyncAttemptAt: new Date(0) } });
    await runPass();
    expect(received.trashed).toEqual(['b-new']);
  });

  it('hides the blocked senders from another household, which cannot change them either', async () => {
    await t.http().post(`${base()}/blocked-senders`).set('Cookie', owner.cookie).send({ sender: SHOP }).expect(204);
    await t.http().get(`${base()}/blocked-senders`).set('Cookie', stranger.cookie).expect(404);
    await t.http().post(`${base()}/blocked-senders`).set('Cookie', stranger.cookie).send({ sender: LIST }).expect(404);
    await t.http().delete(`${base()}/blocked-senders?sender=${SHOP}`).set('Cookie', stranger.cookie).expect(404);
    expect((await blockedRows()).map((row) => row.sender)).toEqual([SHOP]);
  });

  it('refuses a sender that is not text or holds a NUL', async () => {
    for (const sender of [undefined, 5, '', 'a\0@example.test']) {
      await t.http().post(`${base()}/blocked-senders`).set('Cookie', owner.cookie).send({ sender }).expect(400);
    }
  });

  it('ends the blocks when the account is disconnected', async () => {
    await t.http().post(`${base()}/disconnect`).set('Cookie', owner.cookie);
    expect(await blockedRows()).toEqual([]);
  });
});
