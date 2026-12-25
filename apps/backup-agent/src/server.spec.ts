import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from './config';
import { createServer } from './server';
import { Store } from './state';
import type { JobManager } from './jobs';
import { InvalidRequestError } from './errors';

const TOKEN = 't'.repeat(40);

let dir: string;
let server: ReturnType<typeof createServer>;
let base: string;

/** Stand-in for JobManager: only the calls these tests reach. */
function fakeJobs(startBackup: () => unknown): JobManager {
  return {
    running: null,
    maintenance: () => null,
    destination: () => ({ id: 'default', path: '/backups/default' }),
    startBackup,
  } as unknown as JobManager;
}

function start(jobs: JobManager): Promise<void> {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-'));
  const cfg = {
    token: TOKEN,
    destinations: [{ id: 'default', path: '/backups/default' }],
    requireMount: false,
    appVersion: 'test',
  } as unknown as AgentConfig;
  const store = new Store(dir, {
    destinationId: 'default',
    schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 14 },
    lastScheduledSlot: null,
  });
  server = createServer(cfg, store, jobs);
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    }),
  );
}

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dir, { recursive: true, force: true });
});

const auth = { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' };

describe('HTTP: códigos de erro', () => {
  it('um agendamento inválido é um 400 com a mensagem da validação', async () => {
    await start(fakeJobs(() => ({})));
    const res = await fetch(`${base}/v1/config`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ schedule: { kind: 'daily', hour: 99 } }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; message: string };
    expect(body).toEqual({ error: 'invalid', message: 'Hora inválido.' });
  });

  it('um erro inesperado é um 500 genérico: a mensagem interna não sai para o cliente', async () => {
    await start(
      fakeJobs(() => {
        throw new Error('falha interna em /srv/segredo/caminho');
      }),
    );
    const res = await fetch(`${base}/v1/backups`, { method: 'POST', headers: auth });
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).not.toContain('segredo');
    expect(JSON.parse(text)).toEqual({ error: 'internal' });
  });
});

describe('HTTP: autenticação, limites e validação de entrada (senior review 02 L6-10)', () => {
  it('healthz responde sem token; as rotas de serviço exigem o token', async () => {
    await start(fakeJobs(() => ({})));
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    expect((await fetch(`${base}/v1/status`)).status).toBe(401);
  });

  it('um token errado ou em formato errado é 401 e nada é executado', async () => {
    const startBackup = vi.fn(() => ({}));
    await start(fakeJobs(startBackup));
    const wrong = await fetch(`${base}/v1/backups`, { method: 'POST', headers: { authorization: `Bearer ${'x'.repeat(40)}` } });
    expect(wrong.status).toBe(401);
    const notBearer = await fetch(`${base}/v1/backups`, { method: 'POST', headers: { authorization: TOKEN } });
    expect(notBearer.status).toBe(401);
    expect(startBackup).not.toHaveBeenCalled();
  });

  it('um corpo acima de 4096 bytes é 413 e não chega ao serviço', async () => {
    const startBackup = vi.fn(() => ({}));
    await start(fakeJobs(startBackup));
    const big = JSON.stringify({ schedule: { kind: 'off', pad: 'x'.repeat(5000) } });
    const res = await fetch(`${base}/v1/config`, { method: 'PUT', headers: auth, body: big });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'too_large', message: 'Pedido demasiado grande.' });
  });

  it('JSON inválido é 400 com mensagem fixa, sem eco do corpo', async () => {
    await start(fakeJobs(() => ({})));
    const res = await fetch(`${base}/v1/config`, { method: 'PUT', headers: auth, body: '{"schedule": ' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid', message: 'JSON inválido.' });
  });

  it('um corpo que não é um objeto JSON é 400', async () => {
    await start(fakeJobs(() => ({})));
    const res = await fetch(`${base}/v1/config`, { method: 'PUT', headers: auth, body: '[1,2]' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid', message: 'Corpo inválido.' });
  });

  it('um nome de backup que não segue o formato é 400 antes de qualquer operação', async () => {
    const startVerify = vi.fn(() => ({}));
    await start({ ...fakeJobs(() => ({})), startVerify } as unknown as JobManager);
    const res = await fetch(`${base}/v1/backups/..%2Fx/verify`, { method: 'POST', headers: auth, body: '{}' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid', message: 'Nome de backup inválido.' });
    expect(startVerify).not.toHaveBeenCalled();
  });

  it('o destino do pedido segue para o serviço de tarefas, que decide se é autorizado', async () => {
    const destination = vi.fn(() => {
      throw new InvalidRequestError('Destino desconhecido.');
    });
    await start({ ...fakeJobs(() => ({})), destination } as unknown as JobManager);
    const res = await fetch(`${base}/v1/config`, { method: 'PUT', headers: auth, body: JSON.stringify({ destinationId: 'fora' }) });
    expect(res.status).toBe(400);
    expect(destination).toHaveBeenCalledWith('fora');
  });

  it('o restauro passa a confirmação exata ao serviço de tarefas, que a valida', async () => {
    const startRestore = vi.fn(() => ({}));
    await start({ ...fakeJobs(() => ({})), startRestore } as unknown as JobManager);
    const name = 'home-erp-20261122T030000Z';
    const res = await fetch(`${base}/v1/backups/${name}/restore`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ confirm: `RESTAURAR ${name}` }),
    });
    expect(res.status).toBe(202);
    expect(startRestore).toHaveBeenCalledWith('default', name, `RESTAURAR ${name}`, []);
  });

  it('limpar a manutenção sem a frase exata é 400 e não limpa nada', async () => {
    const clearMaintenance = vi.fn();
    await start({ ...fakeJobs(() => ({})), clearMaintenance } as unknown as JobManager);
    const wrong = await fetch(`${base}/v1/maintenance/clear`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ confirm: 'limpar' }),
    });
    expect(wrong.status).toBe(400);
    expect(clearMaintenance).not.toHaveBeenCalled();
    const right = await fetch(`${base}/v1/maintenance/clear`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ confirm: 'LIMPAR MANUTENCAO' }),
    });
    expect(right.status).toBe(200);
    expect(clearMaintenance).toHaveBeenCalledTimes(1);
  });

  it('o limite de operações aceita 1 a 200 e recusa valores fora desse intervalo (L6-07)', async () => {
    await start(fakeJobs(() => ({})));
    for (const bad of ['-5', '0', '201', 'abc']) {
      const res = await fetch(`${base}/v1/jobs?limit=${bad}`, { headers: auth });
      expect(res.status, `limit=${bad}`).toBe(400);
    }
    const ok = await fetch(`${base}/v1/jobs?limit=5`, { headers: auth });
    expect(ok.status).toBe(200);
  });
});
