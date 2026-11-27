// Starts/stops API processes owned by the harness (only PIDs spawned here are ever killed).
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
const REPO_API = process.env.QA_API_DIR ?? '<repo>/apps/api';
export const ROOT = new URL('..', import.meta.url).pathname;
export const dbUrl = (db, params = 'connection_limit=10', port = 5448) => `postgresql://qa@127.0.0.1:${port}/${db}?schema=public${params ? '&' + params : ''}`;

/** Refuses to start on a busy port: a health check would be answered by someone else. */
const assertFree = (port) => new Promise((res, rej) => { const s = createServer(); s.once('error', () => rej(new Error(`port ${port} is busy`))); s.listen(port, '127.0.0.1', () => s.close(res)); });
export async function startApi({ port = 3344, db = 'main', url, env = {}, log = `api-${port}.log`, wait = true } = {}) {
  await assertFree(port);
  const fd = openSync(`${ROOT}${log}`, 'a');
  const child = spawn('node', ['dist/main.js'], {
    cwd: REPO_API,
    env: { PATH: process.env.PATH, DATABASE_URL: url ?? dbUrl(db), API_PORT: String(port), NODE_ENV: 'development', SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef', STORAGE_DIR: `${ROOT}files`, ...env },
    stdio: ['ignore', fd, fd],
  });
  const api = {
    child, pid: child.pid, base: `http://127.0.0.1:${port}`,
    async kill(signal = 'SIGTERM') { if (child.exitCode !== null || child.signalCode) return; const gone = once(child, 'exit'); child.kill(signal); await gone; },
    get alive() { return child.exitCode === null && !child.signalCode; },
  };
  if (wait) await ready(api);
  return api;
}
export async function ready(api, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!api.alive) throw new Error(`API exited (${api.child.exitCode ?? api.child.signalCode})`);
    try { if ((await fetch(`${api.base}/health/ready`)).ok) return; } catch { /* not listening yet */ }
    await delay(100);
  }
  throw new Error('API not ready');
}
