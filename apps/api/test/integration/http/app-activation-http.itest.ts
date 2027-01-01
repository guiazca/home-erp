import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/**
 * Instalar e desativar aplicações pela rota HTTP real (ADR-0060), contra PostgreSQL
 * descartável. Dados sintéticos. O que se prova: só o administrador da instância muda o
 * estado, e o servidor recusa as rotas de uma aplicação que não está ativa.
 */
let t: TestApp;
let admin: Session;
let other: Session;
let previousAdmin: string | null;

const apps = async (session: Session) => (await t.http().get('/api/v1/apps').set('Cookie', session.cookie).expect(200)).body;
const statusOf = async (key: string) => (await apps(admin)).apps.find((a: { key: string }) => a.key === key)?.status;
const post = (session: Session, path: string) => t.http().post(path).set('Cookie', session.cookie).set('Origin', 'http://localhost:5173');
const lastAudit = () => t.prisma.auditEvent.findFirst({ where: { action: { startsWith: 'app.' } }, orderBy: { occurredAt: 'desc' } });

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  admin = await signUp(t, 'Apps Admin');
  other = await signUp(t, 'Apps Outra Casa');
  // The base is shared by other files: this file names its own administrator and puts the
  // previous one back at the end.
  previousAdmin = (await t.prisma.instanceSettings.findUniqueOrThrow({ where: { id: 1 } })).adminUserId;
  await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId } });
});

afterAll(async () => {
  if (t) {
    // Whatever a failed test left behind, the other files find every application active.
    for (const key of ['finance', 'mail', 'price-tracking', 'video-downloads']) {
      await t.prisma.appInstallation.upsert({ where: { key }, update: { active: true }, create: { key, active: true } });
    }
    await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: previousAdmin } });
    await t.close();
  }
});

describe('aplicações da instância (HTTP)', () => {
  it('lista as aplicações da versão, ativas depois da migration, e diz quem as pode gerir', async () => {
    const mine = await apps(admin);
    expect(mine.apps).toEqual([
      { key: 'finance', status: 'active', dependsOn: [] },
      { key: 'family-tasks', status: 'available', dependsOn: [] },
      { key: 'game-deals', status: 'available', dependsOn: [] },
      { key: 'mail', status: 'active', dependsOn: [] },
      { key: 'price-tracking', status: 'active', dependsOn: [] },
      { key: 'video-downloads', status: 'active', dependsOn: [] },
    ]);
    expect(mine.canManage).toBe(true);
    expect((await apps(other)).canManage).toBe(false);
  });

  it('exige sessão para ler a lista', async () => {
    await t.http().get('/api/v1/apps').expect(401);
  });

  it('recusa quem não é o administrador da instância, mesmo sendo OWNER da sua casa, e nada muda', async () => {
    const refused = await post(other, '/api/v1/apps/price-tracking/deactivate').expect(403);
    expect(refused.body.messageCode).toBe('APP_ADMIN_ONLY');
    await post(other, '/api/v1/apps/price-tracking/install').expect(403);
    expect(await statusOf('price-tracking')).toBe('active');
    await t.http().get('/api/v1/price-tracking/items').set('Cookie', other.cookie).expect(200);
  });

  it('desativar fecha as rotas dessa aplicação para todas as casas e deixa as outras abertas', async () => {
    const done = await post(admin, '/api/v1/apps/price-tracking/deactivate').expect(200);
    expect(done.body.apps.find((a: { key: string }) => a.key === 'price-tracking').status).toBe('disabled');

    for (const session of [admin, other]) {
      const refused = await t.http().get('/api/v1/price-tracking/items').set('Cookie', session.cookie).expect(403);
      expect(refused.body.messageCode).toBe('APP_NOT_ACTIVE');
    }
    // Writing is refused too, before the route validates anything.
    const write = await post(admin, '/api/v1/price-tracking/items').send({}).expect(403);
    expect(write.body.messageCode).toBe('APP_NOT_ACTIVE');

    // Another application and the platform keep answering.
    await t.http().get('/api/v1/finance/inbox/counts').set('Cookie', admin.cookie).expect(200);
    await t.http().get('/api/v1/profile').set('Cookie', admin.cookie).expect(200);
    await t.http().get('/api/v1/apps').set('Cookie', other.cookie).expect(200);
  });

  it('uma rota de aplicação desativada nunca responde 200 por variar maiúsculas ou codificação', async () => {
    for (const path of [
      '/API/V1/Price-Tracking/items',
      '/api/v1/PRICE-TRACKING/items',
      '/api/v1/price%2Dtracking/items',
      '/api/v1//price-tracking/items',
    ]) {
      const res = await t.http().get(path).set('Cookie', admin.cookie);
      expect(res.status, path).not.toBe(200);
      expect([403, 404], path).toContain(res.status);
    }
  });

  it('sem sessão, a resposta é a de falta de sessão, não a do estado da aplicação', async () => {
    await t.http().get('/api/v1/price-tracking/items').expect(401);
  });

  it('regista quem desativou, e o estado antes e depois', async () => {
    const event = await lastAudit();
    expect(event).toMatchObject({
      action: 'app.deactivated',
      actorId: admin.userId,
      householdId: admin.householdId,
      changedFields: ['price-tracking'],
      changes: { 'price-tracking': { before: 'active', after: 'disabled' } },
    });
  });

  it('voltar a ativar repõe as rotas, sem perder os dados', async () => {
    await post(admin, '/api/v1/apps/price-tracking/install').expect(200);
    expect(await statusOf('price-tracking')).toBe('active');
    await t.http().get('/api/v1/price-tracking/items').set('Cookie', admin.cookie).expect(200);
    expect((await lastAudit())?.action).toBe('app.activated');
  });

  it('repetir o pedido não muda nada nem grava auditoria', async () => {
    const before = await t.prisma.auditEvent.count({ where: { action: { startsWith: 'app.' } } });
    await post(admin, '/api/v1/apps/price-tracking/install').expect(200);
    expect(await t.prisma.auditEvent.count({ where: { action: { startsWith: 'app.' } } })).toBe(before);
  });

  it('o Financeiro é uma aplicação como as outras: desativado, as suas rotas e os anexos dele recusam', async () => {
    await post(admin, '/api/v1/apps/finance/deactivate').expect(200);
    try {
      const counts = await t.http().get('/api/v1/finance/inbox/counts').set('Cookie', admin.cookie).expect(403);
      expect(counts.body.messageCode).toBe('APP_NOT_ACTIVE');
      // A platform route under a Finance path closes with Finance (see app-manifests.spec.ts).
      const attach = await post(admin, '/api/v1/finance/bills/00000000-0000-7000-8000-000000000000/attachments').expect(403);
      expect(attach.body.messageCode).toBe('APP_NOT_ACTIVE');
      // The platform does not need Finance to answer.
      await t.http().get('/api/v1/auth/me').set('Cookie', admin.cookie).expect(200);
      await t.http().get('/api/v1/profile').set('Cookie', admin.cookie).expect(200);
      await t.http().get('/api/v1/people').set('Cookie', admin.cookie).expect(200);
    } finally {
      await post(admin, '/api/v1/apps/finance/install').expect(200);
    }
    await t.http().get('/api/v1/finance/inbox/counts').set('Cookie', admin.cookie).expect(200);
  });

  it('uma aplicação sem linha está disponível e instalar cria a linha', async () => {
    await t.prisma.appInstallation.delete({ where: { key: 'video-downloads' } });
    expect(await statusOf('video-downloads')).toBe('available');
    await t.http().get('/api/v1/video-downloads/jobs').set('Cookie', admin.cookie).expect(403);
    const refused = await post(admin, '/api/v1/apps/video-downloads/deactivate').expect(409);
    expect(refused.body.messageCode).toBe('APP_NOT_INSTALLED');

    await post(admin, '/api/v1/apps/video-downloads/install').expect(200);
    expect(await statusOf('video-downloads')).toBe('active');
    expect((await lastAudit())?.action).toBe('app.installed');
    await t.http().get('/api/v1/video-downloads/jobs').set('Cookie', admin.cookie).expect(200);
  });

  it('recusa uma chave que não existe nesta versão', async () => {
    const refused = await post(admin, '/api/v1/apps/nao-existe/install').expect(404);
    expect(refused.body.messageCode).toBe('APP_UNKNOWN');
  });
});
