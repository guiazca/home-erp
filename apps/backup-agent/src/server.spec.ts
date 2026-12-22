import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from './config';
import { createServer } from './server';
import { Store } from './state';
import type { JobManager } from './jobs';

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
