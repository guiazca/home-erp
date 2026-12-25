import { ForbiddenException, ServiceUnavailableException, HttpException } from '@nestjs/common';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { BackupController } from './backup.controller';
import { BackupService } from './backup.service';
import { MaintenanceMiddleware } from '../maintenance/maintenance.middleware';
import { MaintenanceService } from '../maintenance/maintenance.service';
import type { InstanceService } from '../instance/instance.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthService, AuthenticatedContext } from '../auth/auth.service';

const ctx = (over: Partial<AuthenticatedContext> = {}): AuthenticatedContext => ({
  userId: 'u1',
  householdId: 'h1',
  role: 'OWNER',
  sessionId: 's',
  ...over,
});
const prismaWith = () => ({ auditEvent: { create: vi.fn(() => Promise.resolve({})) } }) as unknown as PrismaService;
const svc = (adminId = 'u1') =>
  new BackupService(prismaWith(), { isAdmin: (id: string) => Promise.resolve(id === adminId) } as unknown as InstanceService);

afterEach(() => {
  delete process.env.BACKUP_AGENT_URL;
  delete process.env.BACKUP_AGENT_TOKEN;
});

describe('BackupService.assertAdmin', () => {
  it('aceita o primeiro utilizador registado com papel OWNER', async () => {
    await expect(svc('u1').assertAdmin(ctx())).resolves.toBeUndefined();
  });
  it('recusa um proprietário que não é o administrador da instância (registo aberto)', async () => {
    await expect(svc('outro').assertAdmin(ctx())).rejects.toBeInstanceOf(ForbiddenException);
  });
  it.each(['MEMBER', 'VIEWER', 'ADMIN', ''])('recusa o papel %j mesmo sendo o primeiro utilizador', async (role) => {
    await expect(svc('u1').assertAdmin(ctx({ role }))).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('BackupService.call', () => {
  it('sem configuração devolve 503', async () => {
    await expect(svc().call('GET', '/v1/status')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('envia o token como Bearer e devolve o JSON', async () => {
    process.env.BACKUP_AGENT_URL = 'http://agent:4444';
    process.env.BACKUP_AGENT_TOKEN = 'tok'.repeat(12);
    const s = svc();
    const f = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: 1 }), { status: 200 })));
    s.fetchImpl = f;
    await expect(s.call('GET', '/v1/status')).resolves.toEqual({ ok: 1 });
    const [url, init] = f.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe('http://agent:4444/v1/status');
    expect(init.headers.Authorization).toBe(`Bearer ${'tok'.repeat(12)}`);
  });

  it('serviço inacessível: 503 sem detalhes internos', async () => {
    process.env.BACKUP_AGENT_URL = 'http://agent:4444';
    process.env.BACKUP_AGENT_TOKEN = 'tok'.repeat(12);
    const s = svc();
    s.fetchImpl = () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5:4444'));
    const err = await s.call('GET', '/v1/status').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect(JSON.stringify((err as HttpException).getResponse())).not.toContain('10.0.0.5');
  });

  it('recusa uma resposta do serviço maior que o limite, sem a ler por inteiro (senior review, 02 L2-09)', async () => {
    process.env.BACKUP_AGENT_URL = 'http://agent:4444';
    process.env.BACKUP_AGENT_TOKEN = 'tok'.repeat(12);
    const s = svc();
    const huge = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) });
    s.fetchImpl = () => Promise.resolve(new Response(huge, { status: 200 }));
    await expect(s.call('GET', '/v1/status')).rejects.toMatchObject({ status: 502 });
  });

  it('propaga 409 do serviço com a mensagem; um 401 do serviço nunca vira 401 para o utilizador', async () => {
    process.env.BACKUP_AGENT_URL = 'http://agent:4444';
    process.env.BACKUP_AGENT_TOKEN = 'tok'.repeat(12);
    const s = svc();
    s.fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ message: 'Já existe uma operação' }), { status: 409 }));
    await expect(s.call('POST', '/v1/backups')).rejects.toMatchObject({ status: 409 });
    s.fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }));
    await expect(s.call('GET', '/v1/status')).rejects.toMatchObject({ status: 502 });
  });
});

describe('BackupController', () => {
  const make = (password: boolean) => {
    const backup = svc();
    const call = vi.spyOn(backup, 'call').mockResolvedValue({});
    const auth = { confirmPassword: vi.fn(() => Promise.resolve(password)) } as unknown as AuthService;
    return { controller: new BackupController(backup, auth), call };
  };
  const req = { ip: '1.2.3.4' } as never;
  const NAME = 'home-erp-20261122T030000Z';

  it('recusa nomes de backup inválidos antes de falar com o serviço', async () => {
    const { controller, call } = make(true);
    await expect(controller.verify(ctx(), '../../etc/passwd', {})).rejects.toMatchObject({ status: 400 });
    await expect(controller.rehearse(ctx(), 'x;id', {})).rejects.toMatchObject({ status: 400 });
    await expect(controller.restore(ctx(), req, '..%2Fx', { confirm: 'x', password: 'p' })).rejects.toMatchObject({ status: 400 });
    expect(call).not.toHaveBeenCalled();
  });

  it('restauro: palavra-passe errada → 403 e nada é enviado ao serviço', async () => {
    const { controller, call } = make(false);
    await expect(controller.restore(ctx(), req, NAME, { confirm: `RESTAURAR ${NAME}`, password: 'errada' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(call).not.toHaveBeenCalled();
  });

  it('restauro: com palavra-passe certa reencaminha só destino e confirmação (nunca a palavra-passe)', async () => {
    const { controller, call } = make(true);
    await controller.restore(ctx(), req, NAME, {
      destinationId: 'default',
      confirm: `RESTAURAR ${NAME}`,
      password: 'dummy-segredo-do-utilizador',
    });
    expect(call).toHaveBeenCalledWith('POST', `/v1/backups/${NAME}/restore`, {
      destinationId: 'default',
      confirm: `RESTAURAR ${NAME}`,
      acknowledge: undefined,
    });
    expect(JSON.stringify(call.mock.calls)).not.toContain('dummy-segredo-do-utilizador');
  });

  it('um utilizador sem direitos não chega a falar com o serviço', async () => {
    const backup = svc('outro');
    const call = vi.spyOn(backup, 'call').mockResolvedValue({});
    const controller = new BackupController(backup, {} as AuthService);
    await expect(controller.status(ctx())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.run(ctx())).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.config(ctx(), {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('BackupController — destino, identificador do job e conteúdo da auditoria (senior review 02 L2-16)', () => {
  const JOB = '0b6f0e7a-3c1d-4f5e-9a8b-1c2d3e4f5a6b';
  const make = (adminId = 'u1') => {
    const auditCreate = vi.fn(() => Promise.resolve({}));
    const prisma = { auditEvent: { create: auditCreate } } as unknown as PrismaService;
    const backup = new BackupService(prisma, { isAdmin: (id: string) => Promise.resolve(id === adminId) } as unknown as InstanceService);
    const call = vi.spyOn(backup, 'call').mockResolvedValue({ id: JOB });
    const auth = { confirmPassword: vi.fn(() => Promise.resolve(true)) } as unknown as AuthService;
    return { controller: new BackupController(backup, auth), call, auditCreate };
  };

  it('lista com destino válido reencaminha o destino ao agente', async () => {
    const { controller, call } = make();
    await controller.list(ctx(), 'nas-casa');
    expect(call).toHaveBeenCalledWith('GET', '/v1/backups?destination=nas-casa');
  });

  it('lista com destino inválido responde 400 sem falar com o agente', async () => {
    const { controller, call } = make();
    await expect(controller.list(ctx(), '../../etc')).rejects.toMatchObject({ status: 400 });
    await expect(controller.list(ctx(), 'MAIUSCULAS')).rejects.toMatchObject({ status: 400 });
    expect(call).not.toHaveBeenCalled();
  });

  it('job com identificador UUID válido reencaminha esse identificador', async () => {
    const { controller, call } = make();
    await controller.job(ctx(), JOB);
    expect(call).toHaveBeenCalledWith('GET', `/v1/jobs/${JOB}`);
  });

  it('job com identificador que não é UUID responde 400 sem falar com o agente', async () => {
    const { controller, call } = make();
    await expect(controller.job(ctx(), '../jobs')).rejects.toMatchObject({ status: 400 });
    await expect(controller.job(ctx(), `${JOB}?x=1`)).rejects.toMatchObject({ status: 400 });
    expect(call).not.toHaveBeenCalled();
  });

  it('arranque de backup devolve o identificador do job criado pelo agente', async () => {
    const { controller } = make();
    await expect(controller.run(ctx())).resolves.toEqual({ id: JOB });
  });

  it('arranque de backup grava auditoria com ator, agregado e ação exatos, antes de chamar o agente', async () => {
    const { controller, call, auditCreate } = make();
    const order: string[] = [];
    auditCreate.mockImplementation(() => {
      order.push('audit');
      return Promise.resolve({});
    });
    call.mockImplementation(() => {
      order.push('agent');
      return Promise.resolve({ id: JOB });
    });
    await controller.run(ctx({ userId: 'u1', householdId: 'h1' }));
    expect(order).toEqual(['audit', 'agent']);
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        householdId: 'h1',
        actorType: 'HUMAN',
        actorId: 'u1',
        action: 'backup.started',
        entityType: 'Backup',
      }),
    });
  });

  it('restauro grava auditoria com o nome do backup no motivo, entidade UUID do agregado (senior review 02 L2-04)', async () => {
    const { controller, auditCreate } = make();
    const NAME = 'home-erp-20261122T030000Z';
    await controller.restore(ctx({ householdId: 'h1' }), { ip: '1.2.3.4' } as never, NAME, {
      confirm: `RESTAURAR ${NAME}`,
      password: 'dummy-segredo-do-utilizador',
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'backup.restore_requested',
        entityId: 'h1',
        reason: expect.stringContaining(NAME),
        householdId: 'h1',
      }),
    });
  });

  it('alteração de configuração grava auditoria com ação backup.config_changed no agregado do ator', async () => {
    const { controller, auditCreate } = make();
    await controller.config(ctx({ householdId: 'h9' }), {});
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ householdId: 'h9', actorId: 'u1', action: 'backup.config_changed' }),
    });
  });
});

describe('manutenção', () => {
  // Um diretório temporário por suite, removido no fim (senior review, 02 L2-15).
  let dir = '';
  let flag = '';
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maint-'));
    flag = path.join(dir, 'maintenance.json');
  });
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const res = () => {
    const r = {
      code: 0,
      body: undefined as unknown,
      status: vi.fn((c: number) => {
        r.code = c;
        return r;
      }),
      set: vi.fn(() => r),
      type: vi.fn(() => r),
      send: vi.fn((b: unknown) => {
        r.body = b;
        return r;
      }),
      end: vi.fn(() => r),
    };
    return r;
  };

  it('desligada sem MAINTENANCE_FILE', () => {
    expect(new MaintenanceService(undefined).current()).toBeNull();
  });

  it('com a bandeira presente devolve 503 a tudo, exceto saúde e estado', () => {
    fs.writeFileSync(flag, JSON.stringify({ since: '2026-11-22T03:00:00Z', phase: 'Restauro' }));
    const mw = new MaintenanceMiddleware(new MaintenanceService(flag));
    for (const p of ['/api/v1/finance/accounts', '/api/v1/auth/login', '/api/v1/backup/status', '/api/v1/finance/transactions']) {
      const r = res();
      const next = vi.fn();
      mw.use({ originalUrl: p } as never, r as never, next);
      expect(r.code).toBe(503);
      expect(next).not.toHaveBeenCalled();
    }
    for (const p of ['/health/live', '/health/ready', '/api/v1/maintenance']) {
      const next = vi.fn();
      mw.use({ originalUrl: p } as never, res() as never, next);
      expect(next).toHaveBeenCalled();
    }
  });

  it('sem a bandeira tudo passa', () => {
    fs.rmSync(flag, { force: true });
    const mw = new MaintenanceMiddleware(new MaintenanceService(flag));
    const next = vi.fn();
    mw.use({ originalUrl: '/api/v1/finance/accounts?x=1' } as never, res() as never, next);
    expect(next).toHaveBeenCalled();
  });

  it('ao sair da manutenção reinicia o pool de ligações (uma vez), mesmo sem pedidos', async () => {
    fs.writeFileSync(flag, JSON.stringify({ since: 'x', phase: 'Restauro' }));
    const disconnect = vi.fn(() => Promise.resolve());
    const svc = new MaintenanceService(flag, disconnect);
    expect(svc.current(1000)).not.toBeNull();
    expect(disconnect).not.toHaveBeenCalled();
    fs.rmSync(flag, { force: true });
    // Enquanto as ligações são refeitas continua em manutenção.
    expect(svc.current(2000)).not.toBeNull();
    expect(disconnect).toHaveBeenCalledTimes(1);
    // Espera determinística pela reposição das ligações, sem contar microtarefas.
    await vi.waitFor(() => expect(svc.current(3000)).toBeNull());
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
