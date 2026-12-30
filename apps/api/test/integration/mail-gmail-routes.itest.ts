/**
 * Gmail connection routes (ADR-0055, point 3). Synthetic data only. The test environment has no
 * Gmail settings, so the routes must answer 503 and never reach the provider.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GmailConnectionService } from '../../src/modules/mail/application/gmail-connection.service';
import { MailAccountsError } from '../../src/modules/mail/application/mail-accounts.service';
import { MailGmailController } from '../../src/modules/mail/mail-gmail.controller';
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

  it('sends the browser back to the mail screen, and refuses a read, while Gmail is not configured', async () => {
    await t
      .http()
      .get('/api/v1/mail/gmail/callback?code=x&state=y')
      .set('Cookie', owner.cookie)
      .expect(302)
      .expect('Location', '/correio?gmail=indisponivel');
    const res = await t.http().post(`/api/v1/mail/accounts/${accountId}/sync`).set('Cookie', owner.cookie).expect(503);
    expect(res.body).toMatchObject({ messageCode: 'MAIL_OAUTH_NOT_CONFIGURED' });
    const list = await t.http().get('/api/v1/mail/accounts').set('Cookie', owner.cookie).expect(200);
    expect(list.body).toMatchObject({ gmailConfigured: false });
  });
});

describe('coming back from Google, with Gmail configured', () => {
  const complete = vi.fn();
  /** The provider side is replaced; the route, the session and the redirect are the real ones. */
  const configure = (service: unknown) =>
    Object.assign(t.app.get(MailGmailController), { service: service as GmailConnectionService | null });
  const back = (query: string, cookie = owner.cookie) =>
    t.http().get(`/api/v1/mail/gmail/callback${query}`).set('Cookie', cookie).expect(302);

  beforeAll(() => configure({ complete }));
  afterEach(() => complete.mockReset());
  afterAll(() => configure(null));

  it('completes the connection for the person of the session, whatever the address says', async () => {
    complete.mockResolvedValue(undefined);
    const res = await back('?code=codigo-sintetico&state=estado-sintetico&userId=outra-pessoa');
    expect(res.headers.location).toBe('/correio?gmail=ligado');
    expect(complete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: owner.userId, householdId: owner.householdId }), {
      code: 'codigo-sintetico',
      state: 'estado-sintetico',
    });
  });

  it.each([
    ['?error=access_denied', 'cancelado'],
    ['?error=server_error', 'falhou'],
    ['?code=codigo-sintetico', 'expirado'],
    ['?code=&state=', 'expirado'],
  ])('completes nothing for %s and says «%s»', async (query, outcome) => {
    expect((await back(query)).headers.location).toBe(`/correio?gmail=${outcome}`);
    expect(complete).not.toHaveBeenCalled();
  });

  it.each([
    ['MAIL_OAUTH_STATE_INVALID', 'expirado'],
    ['MAIL_ACCOUNT_FORBIDDEN', 'proibido'],
    ['MAIL_ACCOUNT_NOT_FOUND', 'proibido'],
    ['MAIL_OAUTH_EXCHANGE_FAILED', 'falhou'],
  ] as const)('turns %s into the fixed outcome «%s», never the provider text', async (code, outcome) => {
    complete.mockRejectedValue(new MailAccountsError(code));
    expect((await back('?code=x&state=y')).headers.location).toBe(`/correio?gmail=${outcome}`);
  });

  it('does not let a read-only member connect a mailbox', async () => {
    const { userId, householdId } = owner;
    await t.prisma.householdMembership.updateMany({ where: { userId, householdId }, data: { role: 'VIEWER' } });
    try {
      expect((await back('?code=x&state=y')).headers.location).toBe('/correio?gmail=proibido');
      expect(complete).not.toHaveBeenCalled();
    } finally {
      await t.prisma.householdMembership.updateMany({ where: { userId, householdId }, data: { role: 'OWNER' } });
    }
  });
});
