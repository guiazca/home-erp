/**
 * Read routes over stored mail metadata (ADR-0055, points 5 and 6). Synthetic data only: the rows are
 * written by the store, and no provider is called. Covers the titular path, household isolation,
 * disconnection and query validation. Owner-visible and member rules are covered by unit tests.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaMailSyncStore } from '../../src/modules/mail/infrastructure/prisma-mail-sync-store';
import type { MailMessageMetadata } from '../../src/modules/mail/domain/mail-classification';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

let t: TestApp;
let owner: Session;
let stranger: Session;
let accountId: string;
let store: PrismaMailSyncStore;

const MB = 1024 * 1024;

const message = (id: string, overrides: Partial<MailMessageMetadata> = {}): MailMessageMetadata => ({
  providerMessageId: id,
  sender: 'loja@example.test',
  subject: 'Assunto sintético',
  receivedAt: new Date('2026-12-10T00:00:00Z'),
  sizeBytes: 2048,
  hasAttachments: false,
  attachmentBytes: 0,
  listUnsubscribe: null,
  ...overrides,
});

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Correio Leitura');
  stranger = await signUp(t, 'Correio Leitura Externa');

  const res = await t
    .http()
    .post('/api/v1/mail/accounts')
    .set('Cookie', owner.cookie)
    .send({ provider: 'GMAIL', label: 'Conta sintetica leitura', ownerVisible: false })
    .expect(201);
  accountId = res.body.id as string;

  const row = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId }, select: { householdId: true } });
  store = new PrismaMailSyncStore(t.prisma);
  await store.storeMetadata(row.householdId, accountId, [
    message('news', {
      sender: 'news@example.test',
      subject: 'Boletim de dezembro',
      listUnsubscribe: '<mailto:unsub@example.test>',
      receivedAt: new Date('2024-01-05T00:00:00Z'),
      sizeBytes: 500,
    }),
    message('invoice', { subject: 'Fatura sintetica', hasAttachments: true, attachmentBytes: 20 * MB, sizeBytes: 21 * MB }),
    message('plain'),
  ]);
});

afterAll(async () => {
  await t?.close();
});

describe('mail message metadata over HTTP (ADR-0055)', () => {
  it('refuses requests without a session', async () => {
    await t.http().get(`/api/v1/mail/accounts/${accountId}/messages`).expect(401);
  });

  it('lists the stored messages for the titular with their classification flags', async () => {
    const res = await t.http().get(`/api/v1/mail/accounts/${accountId}/messages`).set('Cookie', owner.cookie).expect(200);

    expect(res.body.total).toBe(3);
    const news = res.body.messages.find((m: { providerMessageId: string }) => m.providerMessageId === 'news');
    expect(news).toMatchObject({ isSubscription: true, isOld: true, hasLargeAttachment: false });
    const invoice = res.body.messages.find((m: { providerMessageId: string }) => m.providerMessageId === 'invoice');
    expect(invoice).toMatchObject({ hasLargeAttachment: true, attachmentBytes: 20 * MB });
  });

  it('filters by text and by subscription, and returns the exact total before the limit', async () => {
    const byText = await t.http().get(`/api/v1/mail/accounts/${accountId}/messages?text=boletim`).set('Cookie', owner.cookie).expect(200);
    expect(byText.body.messages.map((m: { providerMessageId: string }) => m.providerMessageId)).toEqual(['news']);

    const subs = await t
      .http()
      .get(`/api/v1/mail/accounts/${accountId}/messages?onlySubscriptions=true&limit=1`)
      .set('Cookie', owner.cookie)
      .expect(200);
    expect(subs.body.total).toBe(1);
    expect(subs.body.messages).toHaveLength(1);
  });

  it('rejects unknown query values with a fixed message code', async () => {
    const res = await t.http().get(`/api/v1/mail/accounts/${accountId}/messages?onlyOld=sim`).set('Cookie', owner.cookie).expect(400);
    expect(res.body).toMatchObject({ messageCode: 'MAIL_MESSAGE_QUERY_INVALID' });
  });

  it('returns the summary: counts and subscription senders', async () => {
    const res = await t.http().get(`/api/v1/mail/accounts/${accountId}/summary`).set('Cookie', owner.cookie).expect(200);

    expect(res.body).toMatchObject({ messageCount: 3, oldCount: 1, largeAttachmentCount: 1 });
    expect(res.body.subscriptionSenders).toEqual([{ sender: 'news@example.test', messageCount: 1, totalBytes: 500 }]);
  });

  it('previews a cleanup without changing anything: the selected messages, and nothing without criteria', async () => {
    const preview = await t
      .http()
      .get(`/api/v1/mail/accounts/${accountId}/cleanup-preview?onlyLargeAttachments=true`)
      .set('Cookie', owner.cookie)
      .expect(200);
    expect(preview.body).toMatchObject({ action: 'move-to-trash', requiresConfirmation: true, messageCount: 1 });
    expect(preview.body.providerMessageIds).toEqual(['invoice']);

    const none = await t.http().get(`/api/v1/mail/accounts/${accountId}/cleanup-preview`).set('Cookie', owner.cookie).expect(200);
    expect(none.body.messageCount).toBe(0);

    const after = await t.http().get(`/api/v1/mail/accounts/${accountId}/messages`).set('Cookie', owner.cookie).expect(200);
    expect(after.body.total).toBe(3);
  });

  it('hides the metadata of an account of another household as not found', async () => {
    await t.http().get(`/api/v1/mail/accounts/${accountId}/messages`).set('Cookie', stranger.cookie).expect(404);
    await t.http().get(`/api/v1/mail/accounts/${accountId}/summary`).set('Cookie', stranger.cookie).expect(404);
  });

  it('stops reading a disconnected account', async () => {
    await t.http().post(`/api/v1/mail/accounts/${accountId}/disconnect`).set('Cookie', owner.cookie).expect(200);

    await t.http().get(`/api/v1/mail/accounts/${accountId}/messages`).set('Cookie', owner.cookie).expect(404);
  });

  // ADR-0055, default 4: imported metadata is erased when the account is disconnected.
  it('erases the stored metadata on disconnect, and a sync still in flight cannot bring it back', async () => {
    expect(await t.prisma.mailMessageMetadata.count({ where: { accountId } })).toBe(0);

    const { householdId } = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId }, select: { householdId: true } });
    await expect(store.storeMetadata(householdId, accountId, [message('tarde')])).rejects.toThrow();
    expect(await t.prisma.mailMessageMetadata.count({ where: { accountId } })).toBe(0);
  });
});

describe('POST /mail/accounts/:id/cleanup (ADR-0055, emenda 28/12/2026)', () => {
  // The shared account above is disconnected by an earlier test, so this block connects its own.
  let cleanupAccountId: string;

  beforeAll(async () => {
    const res = await t
      .http()
      .post('/api/v1/mail/accounts')
      .set('Cookie', owner.cookie)
      .send({ provider: 'GMAIL', label: 'Conta sintetica limpeza', ownerVisible: false })
      .expect(201);
    cleanupAccountId = res.body.id as string;
    const row = await t.prisma.mailAccount.findUniqueOrThrow({ where: { id: cleanupAccountId }, select: { householdId: true } });
    await store.storeMetadata(row.householdId, cleanupAccountId, [
      message('news', { sender: 'news@example.test', listUnsubscribe: '<mailto:unsub@example.test>', sizeBytes: 500 }),
      message('invoice', { hasAttachments: true, attachmentBytes: 20 * MB, sizeBytes: 21 * MB }),
    ]);
  });

  const cleanupUrl = () => `/api/v1/mail/accounts/${cleanupAccountId}/cleanup?senders=news@example.test`;

  it('refuses another household as not found and moves nothing', async () => {
    await t.http().post(cleanupUrl()).set('Cookie', stranger.cookie).send({ messageCount: 1, totalBytes: 500 }).expect(404);
  });

  it('refuses a confirmation that does not repeat count and size as a bad request', async () => {
    const res = await t.http().post(cleanupUrl()).set('Cookie', owner.cookie).send({ messageCount: '1' }).expect(400);
    expect(res.body.messageCode).toBe('MAIL_CLEANUP_CONFIRMATION_INVALID');
  });

  it('answers 503 and keeps every stored row when no Gmail settings exist, so nothing is moved', async () => {
    const res = await t.http().post(cleanupUrl()).set('Cookie', owner.cookie).send({ messageCount: 1, totalBytes: 500 }).expect(503);
    expect(res.body.messageCode).toBe('MAIL_PROVIDER_UNAVAILABLE');

    const listed = await t.http().get(`/api/v1/mail/accounts/${cleanupAccountId}/messages`).set('Cookie', owner.cookie).expect(200);
    expect(listed.body.total).toBe(2);
  });
});
