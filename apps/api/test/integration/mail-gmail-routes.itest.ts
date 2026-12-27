/**
 * Gmail connection routes (ADR-0055, point 3). Synthetic data only. The test environment has no
 * Gmail settings, so the routes must answer 503 and never reach the provider.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

let t: TestApp;
let owner: Session;
let accountId: string;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Correio Rotas Gmail');
  const res = await t
    .http()
    .post('/api/v1/mail/accounts')
    .set('Cookie', owner.cookie)
    .send({ provider: 'GMAIL', label: 'Conta sintetica rotas', ownerVisible: false })
    .expect(201);
  accountId = res.body.id as string;
});

afterAll(async () => {
  await t?.close();
});

describe('Gmail connection routes (ADR-0055, point 3)', () => {
  it('refuses the start of a connection without a session', async () => {
    await t.http().post(`/api/v1/mail/accounts/${accountId}/gmail/authorization`).expect(401);
  });

  it('answers 503 when the Gmail settings are absent, and creates no pending authorization', async () => {
    const res = await t.http().post(`/api/v1/mail/accounts/${accountId}/gmail/authorization`).set('Cookie', owner.cookie).expect(503);
    expect(res.body).toMatchObject({ messageCode: 'MAIL_OAUTH_NOT_CONFIGURED' });

    const pending = await t.prisma.mailPendingGmailAuthorization.count({ where: { accountId } });
    expect(pending).toBe(0);
  });

  it('answers 400 for a callback without state, before any configuration check', async () => {
    await t.http().get('/api/v1/mail/gmail/callback?code=x').set('Cookie', owner.cookie).expect(400);
  });
});
