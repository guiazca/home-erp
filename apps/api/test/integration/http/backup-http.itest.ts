/**
 * Backup e restauro por HTTP: quem pode, o que exige a palavra-passe, e o que chega ao agente.
 *
 * Backup e restauro afetam a INSTÂNCIA inteira. Só o administrador da instância (registado em
 * instance_settings) pode gerir, e o restauro exige também a palavra-passe e a auditoria antes
 * de qualquer chamada. Antes deste ficheiro, estas regras só tinham teste unitário.
 *
 * O agente de backup não é contactado: `BackupService.fetchImpl` é substituído por um gravador.
 * Nenhuma cópia real é criada, lida ou restaurada. Dados fictícios.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BackupService } from '../../../src/platform/backup/backup.service';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

const AGENT_URL = 'http://backup-agent.test';
// Dividido como em http/app.ts: o varrimento de segredos assinala literais longos numa linha só.
const AGENT_TOKEN = ['synthetic', 'agent', 'token', 'for', 'integration', 'tests'].join('-');
const BACKUP = 'home-erp-20261223T090000Z';
const PASSWORD = 'senha-fake-123';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  /** Restore requests already in the audit log when the agent was called (senior review L4-02). */
  auditedRestoresAtCall?: number;
}

let t: TestApp;
let admin: Session;
let other: Session;
let calls: Call[];
let reply: () => Response;
let previousAdmin: string | null;
const previousEnv = { url: process.env.BACKUP_AGENT_URL, token: process.env.BACKUP_AGENT_TOKEN };

beforeAll(async () => {
  process.env.BACKUP_AGENT_URL = AGENT_URL;
  process.env.BACKUP_AGENT_TOKEN = AGENT_TOKEN;
  t = await startApp();
  await openRegistration(t.prisma);
  admin = await signUp(t, 'Admin Backup');
  other = await signUp(t, 'Outra Casa');
  // Estado da instância antes do teste: repõe-se no fim, porque a base é partilhada entre ficheiros.
  previousAdmin = (await t.prisma.instanceSettings.findUniqueOrThrow({ where: { id: 1 }, select: { adminUserId: true } })).adminUserId;
  await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId } });
});

beforeEach(() => {
  calls = [];
  reply = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  // Gravador: repõe-se em cada teste, para que um teste que substitua o comportamento não contamine os seguintes.
  t.app.get(BackupService).fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const auditedRestoresAtCall = await auditRestores();
    calls.push({
      method: String(init?.method),
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auditedRestoresAtCall,
    });
    return reply();
  }) as typeof fetch;
});

afterAll(async () => {
  await t.prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: previousAdmin } });
  if (previousEnv.url === undefined) delete process.env.BACKUP_AGENT_URL;
  else process.env.BACKUP_AGENT_URL = previousEnv.url;
  if (previousEnv.token === undefined) delete process.env.BACKUP_AGENT_TOKEN;
  else process.env.BACKUP_AGENT_TOKEN = previousEnv.token;
  await t.close();
});

const auditRestores = () => t.prisma.auditEvent.count({ where: { householdId: admin.householdId, action: 'backup.restore_requested' } });

describe('quem pode gerir o backup', () => {
  it('uma casa que não é a da instância não vê o estado nem as cópias, e o agente não é chamado', async () => {
    const res = await t.http().get('/api/v1/backup/status').set('Cookie', other.cookie).expect(403);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_ADMIN_ONLY' });
    await t.http().get('/api/v1/backup/backups').set('Cookie', other.cookie).expect(403);
    expect(calls).toHaveLength(0);
  });

  it('sem sessão, nenhuma rota de backup responde com dados', async () => {
    await t.http().get('/api/v1/backup/status').expect(401);
    expect(calls).toHaveLength(0);
  });

  it('o administrador vê o estado, e o pedido chega ao agente com o token', async () => {
    reply = () => new Response(JSON.stringify({ state: 'idle' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const res = await t.http().get('/api/v1/backup/status').set('Cookie', admin.cookie).expect(200);
    expect(res.body).toEqual({ state: 'idle' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url).toBe(`${AGENT_URL}/v1/status`);
    expect(calls[0]!.headers.Authorization).toBe(`Bearer ${AGENT_TOKEN}`);
  });

  it('a verificação e o ensaio são só do administrador', async () => {
    await t.http().post(`/api/v1/backup/backups/${BACKUP}/verify`).set('Cookie', other.cookie).send({}).expect(403);
    await t.http().post(`/api/v1/backup/backups/${BACKUP}/rehearse`).set('Cookie', other.cookie).send({}).expect(403);
    expect(calls).toHaveLength(0);
  });

  it('o administrador pode pedir uma cópia, e fica registada', async () => {
    reply = () => new Response(JSON.stringify({ id: 'job-1' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const res = await t.http().post('/api/v1/backup/backups').set('Cookie', admin.cookie).send({}).expect(202);
    expect(res.body).toEqual({ id: 'job-1' });
    expect(calls[0]).toMatchObject({ method: 'POST', url: `${AGENT_URL}/v1/backups` });
    const events = await t.prisma.auditEvent.count({ where: { householdId: admin.householdId, action: 'backup.started' } });
    expect(events).toBeGreaterThanOrEqual(1);
  });
});

describe('configuração, verificação e trabalhos do backup', () => {
  const JOB = '11111111-1111-4111-8111-111111111111';
  const config = { schedule: { kind: 'daily', hour: 3, minute: 30 }, retention: { keepLast: 7 } };
  const put = (session: Session, body: object) => t.http().put('/api/v1/backup/config').set('Cookie', session.cookie).send(body);
  const audited = () => t.prisma.auditEvent.count({ where: { householdId: admin.householdId, action: 'backup.config_changed' } });

  it('só o administrador muda a configuração, e a mudança fica registada', async () => {
    const before = await audited();
    await put(other, config).expect(403);
    expect(calls).toHaveLength(0);

    await put(admin, config).expect(200);
    expect(calls).toEqual([expect.objectContaining({ method: 'PUT', url: `${AGENT_URL}/v1/config`, body: config })]);
    expect(await audited()).toBe(before + 1);
  });

  it('uma configuração recusada pelo agente não fica registada como mudança', async () => {
    const before = await audited();
    reply = () => new Response(JSON.stringify({ error: 'recusado' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
    await put(admin, config).expect(409);
    expect(await audited()).toBe(before);
  });

  it.each([
    { retention: { keepLast: 0 } },
    { schedule: { kind: 'daily', hour: 24, minute: 0 } },
    { schedule: { kind: 'hourly', hour: 1, minute: 0 } },
    { destinationId: '../fora' },
  ])('recusa %j antes de chamar o agente: guardar zero cópias apagaria todas', async (body) => {
    await put(admin, body).expect(400);
    expect(calls).toHaveLength(0);
  });

  it.each(['verify', 'rehearse'])('o pedido de %s leva ao agente a cópia escolhida', async (action) => {
    await t
      .http()
      .post(`/api/v1/backup/backups/${BACKUP}/${action}`)
      .set('Cookie', admin.cookie)
      .send({ destinationId: 'disco' })
      .expect(202);
    expect(calls).toEqual([
      expect.objectContaining({ method: 'POST', url: `${AGENT_URL}/v1/backups/${BACKUP}/${action}`, body: { destinationId: 'disco' } }),
    ]);
  });

  it('os trabalhos são só do administrador, e um id inválido não chega ao agente', async () => {
    await t.http().get('/api/v1/backup/jobs').set('Cookie', other.cookie).expect(403);
    await t.http().get(`/api/v1/backup/jobs/${JOB}`).set('Cookie', other.cookie).expect(403);
    await t.http().get('/api/v1/backup/jobs/nao-e-um-id').set('Cookie', admin.cookie).expect(400);
    expect(calls).toHaveLength(0);

    await t.http().get('/api/v1/backup/jobs').set('Cookie', admin.cookie).expect(200);
    await t.http().get(`/api/v1/backup/jobs/${JOB}`).set('Cookie', admin.cookie).expect(200);
    expect(calls.map((c) => c.url)).toEqual([`${AGENT_URL}/v1/jobs?limit=50`, `${AGENT_URL}/v1/jobs/${JOB}`]);
  });
});

describe('restauro: confirmação e palavra-passe antes de qualquer chamada', () => {
  const confirm = `RESTAURAR ${BACKUP}`;

  it('um não-administrador não restaura, mesmo com a palavra-passe e a confirmação certas', async () => {
    const before = await auditRestores();
    const res = await t
      .http()
      .post(`/api/v1/backup/backups/${BACKUP}/restore`)
      .set('Cookie', other.cookie)
      .send({ confirm, password: PASSWORD })
      .expect(403);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_ADMIN_ONLY' });
    expect(calls).toHaveLength(0);
    expect(await auditRestores()).toBe(before);
  });

  it('palavra-passe errada: 403, o agente não é chamado e nada fica registado como pedido de restauro', async () => {
    const before = await auditRestores();
    const res = await t
      .http()
      .post(`/api/v1/backup/backups/${BACKUP}/restore`)
      .set('Cookie', admin.cookie)
      .send({ confirm, password: ['palavra', 'passe', 'errada'].join('-') })
      .expect(403);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_PASSWORD_WRONG' });
    expect(calls).toHaveLength(0);
    expect(await auditRestores()).toBe(before);
  });

  it('com a palavra-passe certa, o pedido é registado ANTES de chegar ao agente, com a confirmação', async () => {
    const before = await auditRestores();
    reply = () => new Response(JSON.stringify({ job: 'restore-1' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
    await t
      .http()
      .post(`/api/v1/backup/backups/${BACKUP}/restore`)
      .set('Cookie', admin.cookie)
      .send({ confirm, password: PASSWORD })
      .expect(202);
    expect(await auditRestores()).toBe(before + 1);
    expect(calls).toHaveLength(1);
    // The request must already be audited when the agent is called: an agent that acts without a record is not traceable.
    expect(calls[0]!.auditedRestoresAtCall).toBe(before + 1);
    expect(calls[0]).toMatchObject({ method: 'POST', url: `${AGENT_URL}/v1/backups/${BACKUP}/restore` });
    expect(calls[0]!.body).toMatchObject({ confirm });
  });

  it('um nome de cópia que não segue o formato é recusado antes de qualquer chamada', async () => {
    const res = await t
      .http()
      .post('/api/v1/backup/backups/nome-invalido/restore')
      .set('Cookie', admin.cookie)
      .send({ confirm: 'RESTAURAR nome-invalido', password: PASSWORD })
      .expect(400);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_NAME_INVALID' });
    expect(calls).toHaveLength(0);
  });
});

describe('erros do agente chegam ao administrador como códigos, não como texto cru', () => {
  it('o agente recusa: o estado HTTP acompanha o do agente, com BACKUP_SERVICE_REFUSED', async () => {
    reply = () => new Response('{}', { status: 409, headers: { 'Content-Type': 'application/json' } });
    const res = await t.http().get('/api/v1/backup/status').set('Cookie', admin.cookie).expect(409);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_SERVICE_REFUSED' });
  });

  it('um 401 do agente não se propaga como 401 da API (seria confundido com sessão expirada): 502', async () => {
    reply = () => new Response('{}', { status: 401, headers: { 'Content-Type': 'application/json' } });
    const res = await t.http().get('/api/v1/backup/status').set('Cookie', admin.cookie).expect(502);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_SERVICE_REFUSED' });
  });

  it('um agente inacessível responde 503 com BACKUP_SERVICE_UNREACHABLE', async () => {
    t.app.get(BackupService).fetchImpl = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const res = await t.http().get('/api/v1/backup/status').set('Cookie', admin.cookie).expect(503);
    expect(res.body).toMatchObject({ messageCode: 'BACKUP_SERVICE_UNREACHABLE' });
  });

  it('sem agente configurado, a API não tenta nenhuma ligação e responde 503', async () => {
    const saved = process.env.BACKUP_AGENT_URL;
    delete process.env.BACKUP_AGENT_URL;
    try {
      const res = await t.http().get('/api/v1/backup/status').set('Cookie', admin.cookie).expect(503);
      expect(res.body).toMatchObject({ messageCode: 'BACKUP_NOT_CONFIGURED' });
      expect(calls).toHaveLength(0);
    } finally {
      if (saved === undefined) delete process.env.BACKUP_AGENT_URL;
      else process.env.BACKUP_AGENT_URL = saved;
    }
  });
});
