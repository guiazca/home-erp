// QA-001 BKP-008: no safety backup until the API confirms that it is blocked and
// has no write in progress. Against a real HTTP server standing in for the API.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from './config';
import { JobManager } from './jobs';
import { waitForDrainedApi } from './quiescence';
import type { Runner } from './runner';
import { Store } from './state';

const NAME = 'home-erp-20261122T030000Z';
const SAFETY = 'home-erp-prerestore-20261122T031500Z';

const servers: http.Server[] = [];
function stop(server: http.Server): void {
  server.closeAllConnections();
  server.close();
}
afterEach(() => servers.splice(0).forEach(stop));

type Answer = { status?: number; body?: unknown; raw?: string; hang?: boolean };

/** `answer` is asked on every poll; `polls` counts them. */
async function fakeApi(answer: (poll: number) => Answer) {
  const state = { polls: 0, paths: [] as string[] };
  const server = http.createServer((req, res) => {
    state.paths.push(req.url ?? '');
    const a = answer(++state.polls);
    if (a.hang) return;
    res.writeHead(a.status ?? 200, { 'Content-Type': 'application/json' });
    res.end(a.raw ?? JSON.stringify(a.body ?? {}));
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, state };
}

const confirmed = (blockId: string): Answer => ({ body: { active: true, blockId, drained: true } });
const quick = (url: string) => ({ url, timeoutMs: 300, intervalMs: 10, requestTimeoutMs: 80 });

describe('waiting for the API to confirm it has stopped writing', () => {
  it('returns once the API sees this block and has nothing in progress', async () => {
    const api = await fakeApi(() => confirmed('job-1'));
    await expect(waitForDrainedApi('job-1', quick(api.url))).resolves.toBeUndefined();
    expect(api.state.paths[0]).toBe('/api/v1/maintenance');
  });

  it('keeps waiting while writes are in progress', async () => {
    const api = await fakeApi((poll) => (poll < 4 ? { body: { active: true, blockId: 'job-1', drained: false } } : confirmed('job-1')));
    await waitForDrainedApi('job-1', quick(api.url));
    expect(api.state.polls).toBe(4);
  });

  it.each([
    ['writes never finish', { body: { active: true, blockId: 'job-1', drained: false } }, /escritas em curso/],
    ['it does not see the block', { body: { active: false } }, /não vê o bloqueio/],
    ['it confirms another block', confirmed('job-0'), /não vê o bloqueio/],
    ['it is an older version, which confirms nothing', { body: { active: true, since: 's', phase: 'Restauro' } }, /não confirma/],
    ['it answers an error', { status: 502, body: {} }, /HTTP 502/],
    ['it answers something that is not JSON', { raw: '<html>' }, /resposta inválida/],
    ['it answers JSON that is not an object', { raw: 'null' }, /resposta inválida/],
    ['it never answers', { hang: true }, /sem resposta/],
  ] as Array<[string, Answer, RegExp]>)('gives up when %s', async (_name, answer, reason) => {
    const api = await fakeApi(() => answer);
    await expect(waitForDrainedApi('job-1', quick(api.url))).rejects.toThrow(reason);
  });

  it('gives up when nothing is listening', async () => {
    const api = await fakeApi(() => ({}));
    stop(api.server);
    await expect(waitForDrainedApi('job-1', quick(api.url))).rejects.toThrow(/sem resposta/);
  });

  it('gives up when the API dies while it is waiting', async () => {
    const api = await fakeApi(() => ({ body: { active: true, blockId: 'job-1', drained: false } }));
    const waiting = waitForDrainedApi('job-1', quick(api.url));
    setTimeout(() => stop(api.server), 60);
    await expect(waiting).rejects.toThrow(/sem resposta/);
  });
});

function restoreContext(apiUrl: string, drainTimeoutMs = 400) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-quiesce-'));
  const dest = path.join(root, 'dest');
  fs.mkdirSync(dest);
  const cfg: AgentConfig = {
    host: '127.0.0.1',
    port: 0,
    token: 't'.repeat(40),
    destinations: [{ id: 'default', path: dest }],
    stateDir: path.join(root, 'state'),
    scriptsDir: '/x',
    filesDir: path.join(root, 'files'),
    maintenanceFile: path.join(root, 'maintenance.json'),
    pg: { host: 'h', port: '5432', user: 'u', password: 'dummy-super-secret-pw', database: 'd' },
    requireMount: false,
    appVersion: 't',
    maintenanceSettleMs: 0,
    apiUrl,
    drainTimeoutMs,
  };
  const store = new Store(cfg.stateDir, {
    destinationId: 'default',
    schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 },
    retention: { keepLast: 14 },
    lastScheduledSlot: null,
  });
  const scripts: string[] = [];
  const run: Runner = (script, args) => {
    scripts.push(script);
    return Promise.resolve({
      code: 0,
      result: script === 'backup.sh' ? { name: args.includes('--label') ? SAFETY : NAME, bytes: '1' } : null,
    });
  };
  const jobs = new JobManager(cfg, store, run, (s) => s);
  return { cfg, store, jobs, scripts };
}

/** The API as it behaves: it confirms the block it reads from the flag. */
const readBlock = (file: string): string => (JSON.parse(fs.readFileSync(file, 'utf8')) as { jobId: string }).jobId;

describe('a restore started from the screen', () => {
  it('does not take the safety backup before the API confirms', async () => {
    let flagFile = '';
    const seen: string[][] = [];
    let scripts: string[] = [];
    const api = await fakeApi((poll) => {
      seen.push([...scripts]);
      return { body: { active: true, blockId: readBlock(flagFile), drained: poll >= 5 } };
    });
    const context = restoreContext(api.url, 10_000);
    flagFile = context.cfg.maintenanceFile;
    scripts = context.scripts;

    const job = context.jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await context.jobs.idle();

    expect(job.status).toBe('succeeded');
    expect(seen).toHaveLength(5);
    for (const atPoll of seen) expect(atPoll).toEqual(['verify-backup.sh', 'restore-isolated.sh']);
    expect(context.scripts).toEqual(['verify-backup.sh', 'restore-isolated.sh', 'backup.sh', 'restore-live.sh']);
  });

  it.each([
    ['writes do not finish in time', (flag: string) => ({ body: { active: true, blockId: readBlock(flag), drained: false } })],
    ['the API cannot be asked', () => ({ status: 503 })],
  ] as Array<[string, (flag: string) => Answer]>)('changes nothing and lifts its block when %s', async (_name, answer) => {
    let flagFile = '';
    const api = await fakeApi(() => answer(flagFile));
    const context = restoreContext(api.url);
    flagFile = context.cfg.maintenanceFile;

    const job = context.jobs.startRestore('default', NAME, `RESTAURAR ${NAME}`);
    await context.jobs.idle();

    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/não confirmou/);
    expect(job.error).toMatch(/nada foi alterado/);
    // Not even the safety backup, which prunes nothing but would be of a moving state.
    expect(context.scripts).toEqual(['verify-backup.sh', 'restore-isolated.sh']);
    expect(context.jobs.maintenance()).toBeNull();
    expect(context.jobs.running).toBeNull();
  });
});
