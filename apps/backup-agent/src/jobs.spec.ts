import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from './config';
import { BusyError, InvalidRequestError, JobManager } from './jobs';
import { KILLED, makeRunner, type Runner, type ScriptName } from './runner';
import { createServer } from './server';
import { Store } from './state';

const NAME = 'home-erp-20261122T030000Z';
const SAFETY = 'home-erp-prerestore-20261122T031500Z';
const TOKEN = 't'.repeat(40);

interface Call {
  script: ScriptName;
  args: string[];
  env: NodeJS.ProcessEnv;
}
type Outcome = { code: number; result?: Record<string, string> };

function setup(
  handler: (c: Call) => Outcome | Promise<Outcome> = () => ({ code: 0 }),
  waitForApi: () => Promise<void> = () => Promise.resolve(),
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-'));
  const dest = path.join(root, 'dest');
  fs.mkdirSync(dest);
  const cfg: AgentConfig = {
    host: '127.0.0.1',
    port: 0,
    token: TOKEN,
    destinations: [
      { id: 'default', path: dest },
      { id: 'usb', path: path.join(root, 'usb') },
    ],
    stateDir: path.join(root, 'state'),
    scriptsDir: '/x',
    filesDir: path.join(root, 'files'),
    maintenanceFile: path.join(root, 'maintenance.json'),
    pg: { host: 'h', port: '5432', user: 'u', password: 'dummy-super-secret-pw', database: 'd' },
    requireMount: false,
    appVersion: 't',
    maintenanceSettleMs: 0,
    apiUrl: 'http://127.0.0.1:1',
    drainTimeoutMs: 1,
  };
  const store = new Store(cfg.stateDir, {
    destinationId: 'default',
    schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 14 },
    lastScheduledSlot: null,
  });
  const calls: Call[] = [];
  const run: Runner = async (script, args, env, onLine) => {
    const c = { script, args, env };
    calls.push(c);
    onLine('linha com dummy-super-secret-pw dentro');
    const r = await handler(c);
    return { code: r.code, result: r.result ?? null };
  };
  // The wait for the API has its own tests, in quiescence.spec.ts.
  const jobs = new JobManager(cfg, store, run, (s) => s.replace('dummy-super-secret-pw', '***'), undefined, waitForApi);
  return { cfg, store, jobs, calls, dest };
}

const okBackup = (c: Call): Outcome =>
  c.script === 'backup.sh' ? { code: 0, result: { name: c.args.includes('--label') ? SAFETY : NAME, bytes: '9' } } : { code: 0 };

describe('JobManager', () => {
  it('backup manual: corre backup.sh com --prune e regista nome e tamanho', async () => {
    const { jobs, calls, store, dest } = setup(() => ({ code: 0, result: { name: NAME, bytes: '1234' } }));
    const job = jobs.startBackup('manual');
    await jobs.idle();
    expect(job).toMatchObject({ status: 'succeeded', backupName: NAME, sizeBytes: 1234 });
    expect(calls[0]).toMatchObject({ script: 'backup.sh', args: ['--prune'] });
    expect(calls[0]?.env.BACKUP_DIR).toBe(dest);
    expect(store.readLog(job.id)).toContain('linha com *** dentro');
    expect(store.readLog(job.id)).not.toContain('dummy-super-secret-pw');
  });

  it('o ambiente dos scripts não inclui o token do serviço', async () => {
    const { jobs, calls } = setup(() => ({ code: 0, result: { name: NAME, bytes: '1' } }));
    jobs.startBackup('manual');
    await jobs.idle();
    expect(JSON.stringify(calls[0]?.env)).not.toContain(TOKEN);
    expect(calls[0]?.env.PGPASSWORD).toBe('dummy-super-secret-pw');
  });

  it('recusa operações simultâneas (409) e liberta depois de terminar', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { jobs } = setup(async () => {
      await gate;
      return { code: 0, result: { name: NAME, bytes: '1' } };
    });
    jobs.startBackup('manual');
    expect(() => jobs.startBackup('schedule')).toThrow(BusyError);
    expect(() => jobs.startVerify('default', NAME)).toThrow(BusyError);
    expect(() => jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`)).toThrow(BusyError);
    release();
    await jobs.idle();
    expect(() => jobs.startVerify('default', NAME)).not.toThrow();
    await jobs.idle();
  });

  it('falha do script: estado failed com mensagem sem segredos', async () => {
    const { jobs } = setup(() => ({ code: 1 }));
    const job = jobs.startBackup('manual');
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/falhou/);
    expect(job.error).not.toContain('dummy-super-secret-pw');
    expect(jobs.running).toBeNull();
  });

  it('recusa destinos fora da lista autorizada e nomes de backup inválidos', () => {
    const { jobs } = setup();
    expect(() => jobs.startVerify('/etc', NAME)).toThrow(InvalidRequestError);
    expect(() => jobs.startVerify('default', '../../etc/passwd')).toThrow(InvalidRequestError);
    expect(() => jobs.startRehearse('default', 'x; rm -rf /')).toThrow(InvalidRequestError);
  });

  it('destino indisponível: a operação falha sem executar scripts', async () => {
    const { jobs, calls } = setup();
    const job = jobs.startBackup('manual', 'usb'); // pasta inexistente
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/Destino indisponível/);
    expect(calls).toHaveLength(0);
  });

  describe('restauro', () => {
    it('exige a confirmação exata', () => {
      const { jobs } = setup();
      expect(() => jobs.startRestore('default', NAME, 'RESTAURAR')).toThrow(/Confirmação/);
      expect(() => jobs.startRestore('default', NAME, `restaurar ${NAME}`)).toThrow(/Confirmação/);
      expect(jobs.running).toBeNull();
    });

    it('sequência: verificar → ensaiar → (manutenção) backup de segurança → restauro; manutenção removida no fim', async () => {
      let maintBeforeSafety = false;
      let maintDuringRestore = false;
      const { jobs, calls, cfg } = setup((c) => {
        if (c.script === 'backup.sh') maintBeforeSafety = fs.existsSync(cfg.maintenanceFile);
        if (c.script === 'restore-live.sh') maintDuringRestore = fs.existsSync(cfg.maintenanceFile);
        return okBackup(c);
      });
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(calls.map((c) => c.script)).toEqual(['verify-backup.sh', 'restore-isolated.sh', 'backup.sh', 'restore-live.sh']);
      expect(calls[2]?.args).toEqual(['--label', 'prerestore']);
      expect(maintBeforeSafety).toBe(true);
      expect(maintDuringRestore).toBe(true);
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
      expect(job.status).toBe('succeeded');
    });

    it('verificação falhada: nada é executado a seguir e não há manutenção', async () => {
      const { jobs, calls, cfg } = setup((c) => ({ code: c.script === 'verify-backup.sh' ? 1 : 0 }));
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(calls.map((c) => c.script)).toEqual(['verify-backup.sh']);
      expect(job.status).toBe('failed');
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
    });

    it('backup de segurança falhado: aborta, não restaura e liberta a manutenção', async () => {
      const { jobs, calls, cfg } = setup((c) => ({ code: c.script === 'backup.sh' ? 1 : 0 }));
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(calls.some((c) => c.script === 'restore-live.sh')).toBe(false);
      expect(job.status).toBe('failed');
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
    });

    it('falha antes de alterar o sistema (código 1): falha e liberta a manutenção', async () => {
      const { jobs, cfg } = setup((c) => (c.script === 'restore-live.sh' ? { code: 1 } : okBackup(c)));
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(job.status).toBe('failed');
      expect(job.error).toMatch(/nada foi substituído/);
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
    });

    it('rollback bem-sucedido (código 2): falha, mas sem manutenção', async () => {
      const { jobs, cfg } = setup((c) => (c.script === 'restore-live.sh' ? { code: 2 } : okBackup(c)));
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(job.status).toBe('failed');
      expect(job.error).toMatch(/estado anterior foi reposto/);
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
    });

    it('syncs the maintenance marker before it replaces the old one (senior review, 02 L6-04)', async () => {
      const { jobs, cfg } = setup((c) => okBackup(c));
      const order: string[] = [];
      const realSync = fs.fsyncSync;
      const realRename = fs.renameSync;
      const sync = vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
        order.push('fsync');
        realSync(fd);
      });
      const rename = vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
        order.push(to === cfg.maintenanceFile ? 'rename-marker' : 'rename-other');
        realRename(from, to);
      });
      try {
        jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
        await jobs.idle();
      } finally {
        sync.mockRestore();
        rename.mockRestore();
      }
      const marker = order.indexOf('rename-marker');
      expect(marker).toBeGreaterThan(0);
      expect(order[marker - 1]).toBe('fsync');
    });

    it('sem rollback (código 3): needs_attention com as escritas bloqueadas até limpeza explícita', async () => {
      const { jobs, cfg } = setup((c) => (c.script === 'restore-live.sh' ? { code: 3 } : okBackup(c)));
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(job.status).toBe('needs_attention');
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(true);
      expect(() => jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`)).toThrow(/manutenção/);
      jobs.clearMaintenance();
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
    });
  });

  // The write block of someone else (a recovery from the host, or one left on
  // purpose over an uncertain state) is never overwritten and never removed.
  describe('a write block that is not this restore’s', () => {
    const foreign = JSON.stringify({ since: 'x', phase: 'Restauro', jobId: 'cli' });
    const start = (handler: (c: Call, file: string) => Outcome, wait: (file: string) => Promise<void> = () => Promise.resolve()) => {
      let file = '';
      const context = setup(
        (c) => handler(c, file),
        () => wait(file),
      );
      file = context.cfg.maintenanceFile;
      const job = context.jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      return { ...context, job, file };
    };
    const appear = (file: string) => fs.writeFileSync(file, foreign);

    it('appearing during the rehearsal stops the restore, untouched', async () => {
      const r = start((c, file) => {
        if (c.script === 'restore-isolated.sh') appear(file);
        return okBackup(c);
      });
      await r.jobs.idle();
      expect(r.job.status).toBe('failed');
      expect(r.job.error).toMatch(/outro bloqueio/i);
      expect(r.calls.map((c) => c.script)).toEqual(['verify-backup.sh', 'restore-isolated.sh']);
      expect(fs.readFileSync(r.file, 'utf8')).toBe(foreign);
    });

    it('that replaced this one during the wait survives giving up', async () => {
      const r = start(okBackup, (file) => {
        appear(file);
        return Promise.reject(new Error('a API está sem resposta'));
      });
      await r.jobs.idle();
      expect(r.job.status).toBe('failed');
      expect(fs.readFileSync(r.file, 'utf8')).toBe(foreign);
    });

    it('survives a safety backup that fails', async () => {
      const r = start((c, file) => {
        if (c.script !== 'backup.sh') return okBackup(c);
        appear(file);
        return { code: 75 };
      });
      await r.jobs.idle();
      expect(r.job.status).toBe('failed');
      expect(fs.readFileSync(r.file, 'utf8')).toBe(foreign);
    });

    it.each([75, 1, 2, 0])('survives a live restore that ends with code %i', async (code) => {
      const r = start((c, file) => {
        if (c.script !== 'restore-live.sh') return okBackup(c);
        appear(file);
        return { code };
      });
      await r.jobs.idle();
      expect(fs.readFileSync(r.file, 'utf8')).toBe(foreign);
    });
  });

  describe('compatibilidade e reconhecimentos', () => {
    it('os reconhecimentos seguem para os scripts em COMPAT_ACK', async () => {
      const { jobs, calls } = setup(okBackup);
      jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`, ['legacy', 'newer-version', 'legacy']);
      await jobs.idle();
      const restoreCalls = calls.filter((c) => ['restore-isolated.sh', 'restore-live.sh'].includes(c.script));
      // An empty list would make every() vacuously true: require at least one call.
      expect(restoreCalls.length).toBeGreaterThan(0);
      expect(restoreCalls.every((c) => c.env.COMPAT_ACK === 'legacy,newer-version')).toBe(true);
    });

    it('older-schema e empty-target NÃO são aceites pelo serviço (só pelo recover.sh)', () => {
      const { jobs } = setup();
      expect(() => jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`, ['older-schema'])).toThrow(InvalidRequestError);
      expect(() => jobs.startRehearse('default', NAME, ['empty-target'])).toThrow(InvalidRequestError);
      expect(() => jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`, ['qualquer-coisa'])).toThrow(InvalidRequestError);
      expect(jobs.running).toBeNull();
    });

    it('backup incompatível: recusa no ensaio, sem manutenção, sem backup de segurança e com a razão no erro', async () => {
      const { jobs, calls, cfg } = setup((c) =>
        c.script === 'restore-isolated.sh' ? { code: 1, result: { compat: 'blocked', codes: 'newer-schema' } } : okBackup(c),
      );
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(job.status).toBe('failed');
      expect(job.error).toMatch(/esquema mais recente/);
      expect(job.error).toMatch(/Nada foi alterado/);
      expect(calls.map((c) => c.script)).toEqual(['verify-backup.sh', 'restore-isolated.sh']);
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
    });

    it('backup antigo sem reconhecimento: a razão pede o reconhecimento «legacy»', async () => {
      const { jobs } = setup((c) =>
        c.script === 'restore-isolated.sh' ? { code: 1, result: { compat: 'blocked', codes: 'legacy' } } : okBackup(c),
      );
      const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
      await jobs.idle();
      expect(job.error).toMatch(/anterior à 0\.2\.0/);
    });

    it('o ensaio isolado também comunica a incompatibilidade', async () => {
      const { jobs } = setup(() => ({ code: 1, result: { compat: 'blocked', codes: 'diverged,metadata-mismatch' } }));
      const job = jobs.startRehearse('default', NAME);
      await jobs.idle();
      expect(job.error).toMatch(/diverge/);
      expect(job.error).toMatch(/adulterado/);
    });

    it('o erro de um reconhecimento recusado explica o motivo', () => {
      const { jobs } = setup();
      expect(() => jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`, ['older-schema'])).toThrow(/não permitido/);
    });
  });

  describe('recuperação após reinício', () => {
    it('marca operações em curso como interrompidas e apaga conjuntos parciais', () => {
      const { jobs, store, dest } = setup();
      const j = store.createJob({ kind: 'backup', trigger: 'schedule', destinationId: 'default' });
      fs.mkdirSync(path.join(dest, '.partial-home-erp-20261122T030000Z'));
      fs.mkdirSync(path.join(dest, NAME));
      jobs.recoverAfterRestart();
      expect(j.status).toBe('interrupted');
      expect(fs.existsSync(path.join(dest, '.partial-home-erp-20261122T030000Z'))).toBe(false);
      expect(fs.existsSync(path.join(dest, NAME))).toBe(true);
    });

    it('restauro interrompido mantém a manutenção e pede atenção', () => {
      const { jobs, store, cfg } = setup();
      const j = store.createJob({ kind: 'restore', trigger: 'manual', destinationId: 'default', backupName: NAME });
      fs.writeFileSync(cfg.maintenanceFile, JSON.stringify({ since: 'x', phase: 'Restauro', jobId: j.id }));
      jobs.recoverAfterRestart();
      expect(j.status).toBe('needs_attention');
      expect(fs.existsSync(cfg.maintenanceFile)).toBe(true);
    });
  });
});

describe('servidor HTTP', () => {
  let server: http.Server;
  let base: string;
  let ctx: ReturnType<typeof setup>;
  beforeEach(async () => {
    ctx = setup(() => ({ code: 0, result: { name: NAME, bytes: '5' } }));
    server = createServer(ctx.cfg, ctx.store, ctx.jobs);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterEach(async () => {
    await ctx.jobs.idle();
    await new Promise((r) => server.close(r));
  });
  const call = async (method: string, p: string, body?: unknown, token: string | null = TOKEN) => {
    const res = await fetch(base + p, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };

  it('healthz é público; tudo o resto exige o token', async () => {
    expect((await call('GET', '/healthz', undefined, null)).status).toBe(200);
    for (const [m, p] of [
      ['GET', '/v1/status'],
      ['POST', '/v1/backups'],
      ['PUT', '/v1/config'],
      ['GET', '/v1/jobs'],
      ['POST', '/v1/maintenance/clear'],
    ] as const) {
      const body = m === 'GET' ? undefined : {};
      expect((await call(m, p, body, null)).status).toBe(401);
      expect((await call(m, p, body, 'errado'.repeat(8))).status).toBe(401);
    }
  });

  it('o estado inclui destinos mas nunca caminhos nem segredos', async () => {
    const r = await call('GET', '/v1/status');
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.json);
    expect(text).not.toContain(ctx.dest);
    expect(text).not.toContain('dummy-super-secret-pw');
    expect(text).not.toContain(TOKEN);
  });

  it('configuração: valida destino, agendamento e retenção', async () => {
    expect((await call('PUT', '/v1/config', { destinationId: '/etc' })).status).toBe(400);
    expect((await call('PUT', '/v1/config', { schedule: { kind: 'daily', hour: 25, minute: 0 } })).status).toBe(400);
    expect((await call('PUT', '/v1/config', { retention: { keepLast: 0 } })).status).toBe(400);
    expect((await call('PUT', '/v1/config', { retention: { keepLast: 1000 } })).status).toBe(400);
    const ok = await call('PUT', '/v1/config', { schedule: { kind: 'daily', hour: 3, minute: 30 }, retention: { keepLast: 7 } });
    expect(ok.status).toBe(200);
    expect(ctx.store.config.retention.keepLast).toBe(7);
    expect(ctx.store.config.schedule.kind).toBe('daily');
  });

  it('nomes inválidos e rotas desconhecidas não executam nada; um caminho no corpo é ignorado', async () => {
    expect((await call('POST', '/v1/backups/..%2F..%2Fetc/verify', {})).status).toBe(400);
    expect((await call('POST', '/v1/backups/x;reboot/verify', {})).status).toBe(400);
    expect((await call('POST', '/v1/exec', { cmd: 'id' })).status).toBe(404);
    expect((await call('POST', '/v1/backups', { path: '/etc', destinationId: '/etc' })).status).toBe(202);
    await ctx.jobs.idle();
    expect(ctx.calls.length).toBeGreaterThan(0);
    expect(ctx.calls.every((c) => c.script === 'backup.sh' && c.env.BACKUP_DIR === ctx.dest)).toBe(true);
  });

  it('JSON inválido é recusado', async () => {
    const res = await fetch(base + '/v1/config', { method: 'PUT', headers: { Authorization: `Bearer ${TOKEN}` }, body: '{nao json' });
    expect(res.status).toBe(400);
  });

  it('restauro sem a confirmação exata devolve 400 e não executa nada', async () => {
    const r = await call('POST', `/v1/backups/${NAME}/restore`, { confirm: 'sim' });
    expect(r.status).toBe(400);
    expect(ctx.calls).toHaveLength(0);
  });
  it('caminhos fora de /v1 dão 404; a lista de backups sem parâmetro usa o destino por omissão', async () => {
    expect((await call('GET', '/outro/caminho')).status).toBe(404);
    const r = await call('GET', '/v1/backups');
    expect(r.status).toBe(200);
    expect(r.json).toEqual([]);
  });

  it('restauro sem confirmação nem reconhecimentos devolve 400 e não executa nada', async () => {
    expect((await call('POST', `/v1/backups/${NAME}/restore`, {})).status).toBe(400);
    expect(ctx.calls).toHaveLength(0);
  });

  it('um corpo maior que 4 KiB recebe 413 e não altera nada', async () => {
    const res = await fetch(base + '/v1/config', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ destinationId: 'usb', pad: 'x'.repeat(5000) }),
    });
    expect(res.status).toBe(413);
    expect(ctx.store.config.destinationId).toBe('default');
  });

  it('o corpo tem de ser um objeto JSON', async () => {
    for (const body of ['[1,2]', '5', 'null']) {
      const res = await fetch(base + '/v1/config', { method: 'PUT', headers: { Authorization: `Bearer ${TOKEN}` }, body });
      expect(res.status).toBe(400);
    }
  });

  it('retenção que não é um número inteiro é recusada e a anterior mantém-se', async () => {
    for (const keepLast of ['7', 7.5, true]) {
      expect((await call('PUT', '/v1/config', { retention: { keepLast } })).status).toBe(400);
    }
    expect(ctx.store.config.retention.keepLast).toBe(14);
  });

  it('mudar o agendamento marca um instante novo; mudar só a retenção não', async () => {
    await call('PUT', '/v1/config', { retention: { keepLast: 5 } });
    expect(ctx.store.config.lastScheduledSlot).toBeNull();
    await call('PUT', '/v1/config', { schedule: { kind: 'daily', hour: 4, minute: 0 } });
    expect(ctx.store.config.lastScheduledSlot).not.toBeNull();
  });

  it('lista de operações: limite fora de 1 a 200 é recusado; um id desconhecido dá 404 (L6-07)', async () => {
    await call('POST', '/v1/backups', {});
    await ctx.jobs.idle();
    await call('POST', '/v1/backups', {});
    await ctx.jobs.idle();
    const list = async (p: string): Promise<Array<{ id: string }>> =>
      (await fetch(base + p, { headers: { Authorization: `Bearer ${TOKEN}` } })).json() as Promise<Array<{ id: string }>>;
    expect(await list('/v1/jobs?limit=1')).toHaveLength(1);
    expect((await fetch(base + '/v1/jobs?limit=0', { headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(400);
    expect((await fetch(base + '/v1/jobs?limit=abc', { headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(400);
    const [first] = await list('/v1/jobs');
    const detail = await call('GET', `/v1/jobs/${first?.id}`);
    expect(detail.status).toBe(200);
    expect(typeof detail.json.log).toBe('string');
    expect((await call('GET', '/v1/jobs/nao-existe')).status).toBe(404);
  });

  it('lista de backups: destino não autorizado é recusado; destino sem backups devolve lista vazia', async () => {
    expect((await call('GET', '/v1/backups?destination=/etc')).status).toBe(400);
    const ok = await call('GET', '/v1/backups?destination=usb');
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual([]);
  });

  it('limpar a manutenção exige a confirmação exata', async () => {
    expect((await call('POST', '/v1/maintenance/clear', { confirm: 'limpar' })).status).toBe(400);
    expect((await call('POST', '/v1/maintenance/clear', { confirm: 'LIMPAR MANUTENCAO' })).status).toBe(200);
  });

  it('destino não autorizado e reconhecimento inválido devolvem 400 e não executam nada', async () => {
    expect((await call('POST', `/v1/backups/${NAME}/verify`, { destinationId: '/etc' })).status).toBe(400);
    expect((await call('POST', `/v1/backups/${NAME}/rehearse`, { acknowledge: ['older-schema'] })).status).toBe(400);
    expect(
      (await call('POST', `/v1/backups/${NAME}/restore`, { confirm: `RESTAURAR ${NAME}`, acknowledge: ['empty-target'] })).status,
    ).toBe(400);
    expect(ctx.calls).toHaveLength(0);
  });

  it('método inexistente numa rota conhecida dá 404; o cabeçalho tem de ser Bearer', async () => {
    expect((await call('DELETE', '/v1/status')).status).toBe(404);
    const res = await fetch(base + '/v1/status', { headers: { Authorization: `Basic ${TOKEN}` } });
    expect(res.status).toBe(401);
  });

  it('um erro interno nunca chega ao cliente: resposta genérica, sem o texto do erro', async () => {
    vi.spyOn(ctx.jobs, 'startBackup').mockImplementation(() => {
      throw new Error('falha interna com dummy-super-secret-pw em /var/x');
    });
    const r = await call('POST', '/v1/backups', {});
    expect(r.status).toBe(500);
    expect(r.json).toEqual({ error: 'internal' });
  });

  it('uma operação em curso responde 409 a outra', async () => {
    let finish: () => void = () => {};
    const busy = setup(() => new Promise<Outcome>((r) => (finish = () => r({ code: 0, result: { name: NAME, bytes: '1' } }))));
    const srv = createServer(busy.cfg, busy.store, busy.jobs);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/v1/backups`;
    const post = () =>
      fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: '{}' });
    try {
      expect((await post()).status).toBe(202);
      const second = await post();
      expect(second.status).toBe(409);
      expect((await second.json()) as { error: string }).toMatchObject({ error: 'busy' });
    } finally {
      finish();
      await busy.jobs.idle();
      await new Promise((r) => srv.close(r));
    }
  });
});

describe('audit of 26/11', () => {
  it('skips a scheduled and a manual backup while writes are blocked (L6-01)', () => {
    const { jobs, calls, cfg } = setup(() => ({ code: 0, result: { name: NAME, bytes: '1' } }));
    fs.writeFileSync(cfg.maintenanceFile, JSON.stringify({ since: new Date().toISOString(), phase: 'Restauro', jobId: 'cli' }));
    expect(() => jobs.startBackup('schedule')).toThrow(/manutenção/);
    expect(() => jobs.startBackup('manual')).toThrow(/manutenção/);
    expect(calls).toEqual([]);
  });

  it('keeps writes blocked when the live restore is killed', async () => {
    const { jobs } = setup((c) => (c.script === 'restore-live.sh' ? { code: KILLED } : okBackup(c)));
    const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await jobs.idle();
    expect(job.status).toBe('needs_attention');
    expect(jobs.maintenance()).not.toBeNull();
  });

  it('a script killed by a signal never reads as «failed before changing anything»', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-'));
    fs.writeFileSync(path.join(dir, 'backup.sh'), 'kill -9 $$\n');
    expect(await makeRunner(dir)('backup.sh', [], process.env, () => undefined, 5000)).toMatchObject({ code: KILLED });
  });
});

// A safety backup of a damaged state keeps what existed but cannot be restored.
describe('falhas e casos-limite das operações', () => {
  it('verificação com código diferente de zero: estado failed e a razão no registo', async () => {
    const { jobs, store } = setup((c) => ({ code: c.script === 'verify-backup.sh' ? 2 : 0 }));
    const job = jobs.startVerify('default', NAME);
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/não está íntegro/);
    expect(store.readLog(job.id)).toContain('== Verificação de integridade');
  });

  it('ensaio falhado sem motivo de compatibilidade: mensagem genérica', async () => {
    const { jobs } = setup((c) =>
      c.script === 'restore-isolated.sh' ? { code: 1, result: { compat: 'blocked', codes: '-' } } : { code: 0 },
    );
    const job = jobs.startRehearse('default', NAME);
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/O ensaio de restauro falhou/);
  });

  it('um código de compatibilidade sem texto conhecido aparece pelo próprio código', async () => {
    const { jobs } = setup((c) =>
      c.script === 'restore-isolated.sh' ? { code: 1, result: { compat: 'blocked', codes: 'codigo-novo,legacy' } } : { code: 0 },
    );
    const job = jobs.startRehearse('default', NAME);
    await jobs.idle();
    expect(job.error).toMatch(/codigo-novo/);
    expect(job.error).toMatch(/reconheça explicitamente/);
  });

  it('o script devolve um nome de backup inválido: falha e não grava o nome', async () => {
    const { jobs } = setup(() => ({ code: 0, result: { name: '../../etc', bytes: '1' } }));
    const job = jobs.startBackup('manual');
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/nome de backup inválido/);
    expect(job.backupName).toBeNull();
  });

  it('um backup sem tamanho reportado fica sem tamanho, não com zero', async () => {
    const { jobs } = setup(() => ({ code: 0, result: { name: NAME } }));
    const job = jobs.startBackup('manual');
    await jobs.idle();
    expect(job.status).toBe('succeeded');
    expect(job.sizeBytes).toBeNull();
  });

  it('erro inesperado do executor: sanitizado no estado e no registo', async () => {
    const { jobs, store } = setup(() => Promise.reject(new Error('ligação recusada com dummy-super-secret-pw')));
    const job = jobs.startBackup('manual');
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toContain('***');
    expect(job.error).not.toContain('dummy-super-secret-pw');
    expect(store.readLog(job.id)).toContain('ERRO: ');
    expect(store.readLog(job.id)).not.toContain('dummy-super-secret-pw');
  });

  it('um erro que não é uma exceção também fica como texto', async () => {
    // Um valor que não é Error (o caminho String(e) do executor), guardado numa variável sem tipo estático de Error.
    const raw: unknown = 'falha bruta';
    const { jobs } = setup(() =>
      Promise.resolve().then(() => {
        throw raw;
      }),
    );
    const job = jobs.startBackup('manual');
    await jobs.idle();
    expect(job.error).toBe('falha bruta');
  });

  it('limpar a manutenção enquanto há operação em curso é recusado', async () => {
    let finish: () => void = () => {};
    const { jobs } = setup(() => new Promise<Outcome>((r) => (finish = () => r({ code: 0, result: { name: NAME, bytes: '1' } }))));
    const job = jobs.startBackup('manual');
    expect(() => jobs.clearMaintenance()).toThrow(BusyError);
    finish();
    await jobs.idle();
    expect(job.status).toBe('succeeded');
  });

  it('a API não confirma o fim das escritas (rejeição sem Error): nada é alterado', async () => {
    const raw: unknown = 'sem resposta da API';
    const { jobs, calls, cfg } = setup(
      () => ({ code: 0 }),
      () =>
        Promise.resolve().then(() => {
          throw raw;
        }),
    );
    const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/sem resposta da API/);
    expect(job.error).toMatch(/nada foi alterado/);
    expect(calls.map((c) => c.script)).toEqual(['verify-backup.sh', 'restore-isolated.sh']);
    expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
  });

  it('restauro com nome inválido é recusado antes de qualquer alteração', () => {
    const { jobs, calls } = setup();
    expect(() => jobs.startRestore('default', '../../etc', 'RESTAURAR ../../etc')).toThrow(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it('ensaio falhado sem resultado do script: mensagem genérica', async () => {
    const { jobs } = setup((c) => (c.script === 'restore-isolated.sh' ? { code: 1 } : { code: 0 }));
    const job = jobs.startRehearse('default', NAME);
    await jobs.idle();
    expect(job.error).toMatch(/O ensaio de restauro falhou/);
  });

  it('ao arrancar, uma operação já concluída não é reescrita como interrompida', () => {
    const { jobs, store } = setup();
    const done = store.createJob({ kind: 'backup', trigger: 'manual', destinationId: 'default', status: 'succeeded' });
    jobs.recoverAfterRestart();
    expect(done.status).toBe('succeeded');
    expect(done.error).toBeNull();
  });

  it('com a espera pela manutenção ativa, o bloqueio fica até ao fim da espera e depois é levantado', async () => {
    const { jobs, cfg, calls } = setup(() => ({ code: 0, result: { name: NAME, bytes: '1' } }));
    cfg.maintenanceSettleMs = 20;
    const job = jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await jobs.idle();
    expect(job.status).toBe('succeeded');
    expect(calls.at(-1)?.script).toBe('restore-live.sh');
    expect(fs.existsSync(cfg.maintenanceFile)).toBe(false);
  });

  it('restauro com destino indisponível falha antes de verificar', async () => {
    const { jobs, calls } = setup();
    const job = jobs.startRestore('usb', NAME, `RESTAURAR ${NAME}`);
    await jobs.idle();
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/Destino indisponível/);
    expect(calls).toHaveLength(0);
  });
});

describe('a safety backup marked as incomplete', () => {
  const writeSet = (dest: string, name: string, damaged: number) => {
    fs.mkdirSync(path.join(dest, name), { recursive: true });
    for (const f of ['db.dump', 'files.tar.gz', 'counts.txt', 'SHA256SUMS', 'migrations.txt'])
      fs.writeFileSync(path.join(dest, name, f), 'x');
    fs.writeFileSync(path.join(dest, name, 'INFO.txt'), `created_utc=x meta=2 originals_damaged=${damaged}`);
  };

  it('is refused for restore before anything runs, whatever the screen offers', async () => {
    const { jobs, calls, dest } = setup(okBackup);
    writeSet(dest, SAFETY, 2);
    expect(() => jobs.startRestore('default', SAFETY, `RESTAURAR ${SAFETY}`)).toThrow(/incompleto/i);
    await jobs.idle();
    expect(calls).toEqual([]);
    expect(jobs.maintenance()).toBeNull();
  });

  it('is announced as incomplete by the restore that creates it', async () => {
    const context = setup((c) => {
      if (c.script === 'backup.sh') writeSet(context.dest, SAFETY, 1);
      return okBackup(c);
    });
    const job = context.jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await context.jobs.idle();
    expect(job.status).toBe('succeeded');
    const log = context.store.readLog(job.id);
    expect(log).toMatch(/INCOMPLETO/);
    expect(log.trim().split('\n').at(-1)).toMatch(/INCOMPLETO/);
  });

  // The history showed «Restauro <safety backup>, Concluído»: the set that cannot
  // be restored read as the one that had been restored.
  it('never takes the place of the restored backup in the history', async () => {
    const context = setup((c) => {
      if (c.script === 'backup.sh') writeSet(context.dest, SAFETY, 1);
      return okBackup(c);
    });
    const job = context.jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await context.jobs.idle();
    expect(job.backupName).toBe(NAME);
    expect(context.store.readLog(job.id)).toContain(`Backup de segurança criado: ${SAFETY}`);
  });
});

describe('manutenção: bloqueio e falha fechada (senior review L6-01, L6-02)', () => {
  it('a manual backup is refused while the system is in maintenance, as a scheduled one is', () => {
    const { jobs, cfg, calls } = setup();
    fs.writeFileSync(cfg.maintenanceFile, JSON.stringify({ since: 'x', phase: 'Restauro', jobId: 'j1' }));

    expect(() => jobs.startBackup('manual')).toThrow(InvalidRequestError);
    expect(calls).toHaveLength(0);
  });

  it('an unreadable maintenance file blocks, it does not read as "no maintenance"', () => {
    const { jobs, cfg } = setup();
    fs.writeFileSync(cfg.maintenanceFile, '{"since": "trunc');

    expect(jobs.maintenance()).not.toBeNull();
    expect(() => jobs.startBackup('schedule')).toThrow(InvalidRequestError);
  });

  it('a missing maintenance file means no maintenance', () => {
    const { jobs } = setup();
    expect(jobs.maintenance()).toBeNull();
  });
});
