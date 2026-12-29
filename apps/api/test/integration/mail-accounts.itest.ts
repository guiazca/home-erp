/**
 * Mail accounts over HTTP (ADR-0055). Synthetic data only: no mailbox, no provider call.
 * Covers the titular path, the household isolation and the authentication guard.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';

let t: TestApp;
let owner: Session;
let stranger: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Correio Titular');
  stranger = await signUp(t, 'Correio Outra Casa');
});

afterAll(async () => {
  await t?.close();
});

describe('mail accounts over HTTP', () => {
  it('refuses requests without a session', async () => {
    await t.http().get('/api/v1/mail/accounts').expect(401);
  });

  it('starts with no accounts for a new household', async () => {
    const res = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    expect(res.body).toMatchObject({ accounts: [] });
  });

  it('registers an account for the titular and hides household identifiers', async () => {
    const res = await t
      .http()
      .post('/api/v1/mail/accounts')
      .set('Cookie', owner.cookie)
      .send({ provider: 'GMAIL', label: 'Pessoal ficticia', ownerVisible: false })
      .expect(201);

    expect(res.body).toMatchObject({ provider: 'GMAIL', label: 'Pessoal ficticia', status: 'CONNECTED', ownerVisible: false });
    expect(res.body).not.toHaveProperty('householdId');
    expect(res.body).not.toHaveProperty('holderPersonId');
  });

  it('lets the titular change the owner-visible flag', async () => {
    const list = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    const id = list.body.accounts[0].id as string;

    const res = await t
      .http()
      .patch(`/api/v1/mail/accounts/${id}/owner-visible`)
      .set('Cookie', owner.cookie)
      .send({ ownerVisible: true })
      .expect(200);
    expect(res.body.ownerVisible).toBe(true);

    const events = await t.prisma.auditEvent.findMany({
      where: { entityType: 'MailAccount', entityId: id, action: 'MAIL_ACCOUNT_UPDATED' },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ householdId: expect.any(String), changedFields: ['ownerVisible'], actorType: 'HUMAN' });
    expect(JSON.stringify(events[0])).not.toContain('true');
  });

  it('answers not found to another household, for read and for writes', async () => {
    const list = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    const id = list.body.accounts[0].id as string;

    expect((await t.http().get('/api/v1/mail/accounts').set('Cookie', stranger.cookie).expect(200)).body).toMatchObject({ accounts: [] });
    await t
      .http()
      .patch(`/api/v1/mail/accounts/${id}/owner-visible`)
      .set('Cookie', stranger.cookie)
      .send({ ownerVisible: false })
      .expect(404);
    await t.http().post(`/api/v1/mail/accounts/${id}/disconnect`).set('Cookie', stranger.cookie).expect(404);
  });

  it('rejects an unknown provider and an empty label as bad requests', async () => {
    await t
      .http()
      .post('/api/v1/mail/accounts')
      .set('Cookie', owner.cookie)
      .send({ provider: 'FAX', label: 'x', ownerVisible: false })
      .expect(400);
    await t
      .http()
      .post('/api/v1/mail/accounts')
      .set('Cookie', owner.cookie)
      .send({ provider: 'GMAIL', label: '   ', ownerVisible: false })
      .expect(400);
  });

  it('disconnects the account and removes it from the list', async () => {
    const list = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    const id = list.body.accounts[0].id as string;

    const res = await t.http().post(`/api/v1/mail/accounts/${id}/disconnect`).set('Cookie', owner.cookie).expect(200);
    expect(res.body.status).toBe('DISCONNECTED');

    const after = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    expect(after.body).toMatchObject({ accounts: [] });
  });
});
