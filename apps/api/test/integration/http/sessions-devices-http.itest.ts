/**
 * Sessions per device (D-10) through the real app: the list is the person's own, and
 * ending a session is refused for anyone else. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

let t: TestApp;
let owner: Session;
let outsider: Session;

const PASSWORD = 'senha-fake-123';

/** A second browser session for the same person: a login from another device. */
async function loginFrom(email: string, userAgent: string): Promise<string> {
  const res = await t.http().post('/api/v1/auth/login').set('User-Agent', userAgent).send({ email, password: PASSWORD }).expect(200);
  const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('home_erp_session='))!;
  return cookie.split(';')[0] ?? '';
}

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Sessoes Dono');
  outsider = await signUp(t, 'Sessoes Outra Casa');
});

afterAll(async () => {
  await t.close();
});

describe('sessions per device over HTTP (D-10)', () => {
  it('lists only the own live browser sessions, with the current one marked and no secrets', async () => {
    const ownerEmail = owner.email;
    const second = await loginFrom(ownerEmail, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4) Version/17.4 Safari/604.1');

    const res = await t.http().get('/api/v1/auth/sessions').set('Cookie', owner.cookie).expect(200);
    const body = res.body as { id: string; device: unknown; current: boolean }[];

    expect(body.length).toBeGreaterThanOrEqual(2);
    expect(body.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(body)).not.toMatch(/Mozilla|tokenHash|ipAddress|userAgent|home_erp_session/);
    expect(body.some((s) => JSON.stringify(s.device) === JSON.stringify({ browser: 'safari', os: 'ios' }))).toBe(true);
    expect(second).toContain('home_erp_session=');
  });

  it("refuses another household's person a session of this person, and leaves it open", async () => {
    const mine = (await t.http().get('/api/v1/auth/sessions').set('Cookie', owner.cookie).expect(200)).body as {
      id: string;
      current: boolean;
    }[];
    const target = mine.find((s) => !s.current)!;

    await t.http().post(`/api/v1/auth/sessions/${target.id}/revoke`).set('Cookie', outsider.cookie).expect(404);
    await t.http().get('/api/v1/auth/me').set('Cookie', owner.cookie).expect(200);
  });

  it('ends one of the own other sessions, which then no longer opens', async () => {
    const second = await loginFrom(owner.email, 'Mozilla/5.0 (Windows NT 10.0) Firefox/126.0');
    const mine = (await t.http().get('/api/v1/auth/sessions').set('Cookie', owner.cookie).expect(200)).body as {
      id: string;
      current: boolean;
    }[];
    const target = mine.find((s) => !s.current)!;

    await t.http().post(`/api/v1/auth/sessions/${target.id}/revoke`).set('Cookie', owner.cookie).expect(204);
    await t.http().get('/api/v1/auth/me').set('Cookie', second).expect(401);
    await t.http().get('/api/v1/auth/me').set('Cookie', owner.cookie).expect(200);
  });

  it('will not end the current session without confirmation, and does so with it', async () => {
    const current = (await t.http().get('/api/v1/auth/sessions').set('Cookie', owner.cookie).expect(200)).body.find(
      (s: { current: boolean }) => s.current,
    ) as { id: string };

    await t.http().post(`/api/v1/auth/sessions/${current.id}/revoke`).set('Cookie', owner.cookie).send({}).expect(409);
    await t.http().get('/api/v1/auth/me').set('Cookie', owner.cookie).expect(200);

    const ended = await t
      .http()
      .post(`/api/v1/auth/sessions/${current.id}/revoke`)
      .set('Cookie', owner.cookie)
      .send({ confirmCurrent: true })
      .expect(204);
    expect(String(ended.headers['set-cookie'] ?? '')).toContain('home_erp_session=;');
    await t.http().get('/api/v1/auth/me').set('Cookie', owner.cookie).expect(401);
  });

  it('answers 404 for an id that is not a session, and 400 for an id that is not a UUID', async () => {
    await t.http().post('/api/v1/auth/sessions/00000000-0000-4000-8000-000000000000/revoke').set('Cookie', outsider.cookie).expect(404);
    await t.http().post('/api/v1/auth/sessions/nao-e-um-id/revoke').set('Cookie', outsider.cookie).expect(400);
  });
});
