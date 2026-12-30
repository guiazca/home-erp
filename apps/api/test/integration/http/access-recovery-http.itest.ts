/**
 * Recuperação de acesso e idioma da instalação pela rota HTTP real: mudar a palavra-passe,
 * usar o link de recuperação, retirar e devolver o acesso, e escolher o idioma.
 *
 * Os serviços já têm teste. Aqui prova-se o que só a rota mostra: que sessões abrem e fecham,
 * e que o papel é decidido no servidor (I2). Dados sintéticos; palavras-passe inventadas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../../../src/shared/error-catalog';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

const PASSWORD = 'senha-fake-123';
const NEW_PASSWORD = 'dummy-nova-senha-123';

let t: TestApp;
let admin: Session;
let stranger: Session;
let previous: { adminUserId: string | null; language: string };

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  admin = await signUp(t, 'Acesso Admin');
  stranger = await signUp(t, 'Acesso Outra Casa');
  previous = await t.prisma.instanceSettings.findUniqueOrThrow({ where: { id: 1 }, select: { adminUserId: true, language: true } });
  await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId } });
});

afterAll(async () => {
  if (!t) return;
  // The database is shared by other files: the administrator and the language go back.
  await t.prisma.instanceSettings.update({ where: { id: 1 }, data: previous });
  setActiveLocale(previous.language);
  await t.close();
});

const post = (path: string, body: object, cookie?: string) => {
  const req = t.http().post(`/api/v1/${path}`);
  return (cookie ? req.set('Cookie', cookie) : req).send(body);
};
const cookieOf = (res: { headers: Record<string, unknown> }) =>
  ((res.headers['set-cookie'] as string[] | undefined) ?? []).find((c) => c.startsWith('home_erp_session='))!.split(';')[0]!;
const login = (email: string, password: string) => post('auth/login', { email, password });
const opens = async (cookie: string) => (await t.http().get('/api/v1/auth/me').set('Cookie', cookie)).status;

/** Invites a member into the administrator's household, through the routes. */
async function member(label: string) {
  const email = `${label}.${Math.random().toString(36).slice(2, 10)}@example.test`;
  const invite = await post('invites', { email, expiresInDays: 3, role: 'MEMBER' }, admin.cookie).expect(201);
  const res = await post('auth/register', { email, password: PASSWORD, displayName: label, inviteToken: invite.body.token }).expect(201);
  const membership = await t.prisma.householdMembership.findFirstOrThrow({ where: { userId: res.body.user.id } });
  expect(membership.householdId).toBe(admin.householdId);
  return { email, cookie: cookieOf(res), membershipId: membership.id };
}

describe('mudar a própria palavra-passe', () => {
  it('fecha as outras sessões, mantém a atual com um cookie novo, e só a nova palavra-passe entra', async () => {
    const m = await member('muda');
    const elsewhere = cookieOf(await login(m.email, PASSWORD).expect(200));

    const res = await post('auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, m.cookie).expect(200);

    expect(res.body).toEqual({ otherSessionsEnded: 1 });
    expect(await opens(elsewhere)).toBe(401);
    expect(await opens(cookieOf(res))).toBe(200);
    await login(m.email, PASSWORD).expect(401);
    await login(m.email, NEW_PASSWORD).expect(200);
  });
});

describe('link de recuperação', () => {
  it('muda a palavra-passe uma única vez e termina as sessões abertas', async () => {
    const m = await member('recupera');
    const { token } = (await post(`members/${m.membershipId}/password-reset`, {}, admin.cookie).expect(201)).body as { token: string };

    await post('auth/password-reset', { token, newPassword: NEW_PASSWORD }).expect(200);

    expect(await opens(m.cookie)).toBe(401);
    await login(m.email, PASSWORD).expect(401);
    await login(m.email, NEW_PASSWORD).expect(200);
    const again = await post('auth/password-reset', { token, newPassword: 'dummy-terceira-senha-123' }).expect(404);
    expect(again.body).toMatchObject({ messageCode: 'AUTH_RECOVERY_LINK_INVALID' });
    await login(m.email, NEW_PASSWORD).expect(200);
  });

  it('quem não é administrador da instância não cria links, nem para a sua casa', async () => {
    const m = await member('sem-poder');
    await post(`members/${m.membershipId}/password-reset`, {}, m.cookie).expect(403);
    await post(`members/${m.membershipId}/password-reset`, {}, stranger.cookie).expect(403);
  });
});

describe('retirar e devolver o acesso', () => {
  it('sem acesso, a sessão fecha e o login é recusado; devolvido, volta a entrar', async () => {
    const m = await member('vai-e-volta');

    await post(`members/${m.membershipId}/revoke`, { reason: 'Teste' }, admin.cookie).expect(200);
    expect(await opens(m.cookie)).toBe(401);
    expect((await login(m.email, PASSWORD)).status).toBeGreaterThanOrEqual(400);

    await post(`members/${m.membershipId}/restore`, {}, stranger.cookie).expect(403);
    await post(`members/${m.membershipId}/restore`, {}, admin.cookie).expect(200);
    // The old session does not come back by itself.
    expect(await opens(m.cookie)).toBe(401);
    await login(m.email, PASSWORD).expect(200);
  });
});

describe('a lista de membros', () => {
  it('traz só as pessoas da própria casa', async () => {
    const m = await member('listado');
    const mine = JSON.stringify((await t.http().get('/api/v1/auth/members').set('Cookie', admin.cookie).expect(200)).body);
    expect(mine).toContain('listado');
    expect(mine).not.toContain(stranger.userId);

    const theirs = JSON.stringify((await t.http().get('/api/v1/auth/members').set('Cookie', stranger.cookie).expect(200)).body);
    expect(theirs).not.toContain('listado');
    expect(theirs).not.toContain(m.email);
  });
});

describe('idioma da instalação', () => {
  const setLanguage = (language: unknown, cookie: string) =>
    t.http().patch('/api/v1/instance/language').set('Cookie', cookie).send({ language });
  const current = async () => (await t.http().get('/api/v1/instance/public').expect(200)).body.language as string;

  it('o dono de outra casa é recusado e o idioma fica como estava', async () => {
    const before = await current();
    await setLanguage(before, stranger.cookie).expect(403);
    await t.http().patch('/api/v1/instance/language').send({ language: before }).expect(401);
    expect(await current()).toBe(before);
  });

  it('o administrador guarda um idioma disponível, e toda a gente o recebe com a sessão', async () => {
    const { supportedLanguages } = (await t.http().get('/api/v1/instance/public').expect(200)).body as { supportedLanguages: string[] };
    const language = supportedLanguages.at(-1)!;

    await setLanguage(language, admin.cookie).expect(200);

    expect(await current()).toBe(language);
    const me = await t.http().get('/api/v1/auth/me').set('Cookie', stranger.cookie).expect(200);
    expect(me.body.household.locale).toBe(language);
  });

  it('recusa um idioma sem tradução e um valor que não é texto', async () => {
    const before = await current();
    const refused = await setLanguage('xx-XX', admin.cookie).expect(400);
    expect(refused.body).toMatchObject({ messageCode: 'INSTANCE_LANGUAGE_UNSUPPORTED' });
    await setLanguage(7, admin.cookie).expect(400);
    expect(await current()).toBe(before);
  });
});
