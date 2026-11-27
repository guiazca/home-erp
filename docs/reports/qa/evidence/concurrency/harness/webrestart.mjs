// Restart of the web layer (own nginx container with the production nginx.conf, proxy pointed at the own API on 3348)
// while writes are going through it; then the API process restarts behind it. usage: node webrestart.mjs
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { client, must, one, uniq, PASSWORD } from './lib.mjs';
import { invariants } from './invariants.mjs';
import { startApi, ROOT } from './apiproc.mjs';
const NAME = 'home-erp-qa-concurrency-web', DB = 'dbfail';
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
// A fixed free loopback port: an ephemeral publication would change on restart and break the clients.
const WEBPORT = await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
let api = await startApi({ port: 3348, db: DB, log: 'api-web.log' });
docker('run', '-d', '--name', NAME, '-p', `127.0.0.1:${WEBPORT}:8080`, '-v', `${ROOT}web/nginx.conf:/etc/nginx/conf.d/default.conf:ro`, '-v', `${ROOT}web/security-headers.conf:/etc/nginx/security-headers.conf:ro`, '-v', `${ROOT}web/dist:/usr/share/nginx/html:ro`, 'nginx:1.28-alpine');
try {
  const url = () => `http://127.0.0.1:${WEBPORT}`;
  const waitWeb = async () => { for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url()}/healthz`)).ok) return; } catch { /* starting */ } await delay(100); } throw new Error('web not ready'); };
  await waitWeb();
  const c = client(url()); const email = `${uniq('web')}@exemplo.local`;
  must(await c.post('/auth/register', { email, password: PASSWORD, displayName: 'Sintetico' }), 'reg'); must(await c.post('/auth/login', { email, password: PASSWORD }), 'login');
  const H = one(`select m."householdId" from household_memberships m join users u on u.id=m."userId" where u.email='${email}'`, DB);
  const cat = must(await c.get('/categories/flat'), 'cats').find((x) => x.type === 'EXPENSE').id;
  const A = must(await c.post('/accounts', { name: 'A', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }), 'acc').id;
  const run = async (label, disturb) => {
    const sent = []; let stop = false;
    const pump = (async () => { while (!stop && sent.length < 150) { const d = uniq('webw'); const cc = client(url()); cc.cookie = c.cookie; sent.push(cc.post('/transactions/expense', { accountId: A, categoryId: cat, amount: '1.00', currency: 'EUR', date: '2026-11-20', description: d }).then((r) => ({ r, d }))); await delay(40); } })();
    await delay(500); await disturb(); await delay(800); stop = true; await pump;
    const res = await Promise.all(sent); await delay(500);
    const matrix = {};
    for (const { r, d } of res) { const n = one(`select count(*) from transactions where description='${d}'`, DB); const k = `${r.status}${r.json?.title ? ' ' + r.json.title : r.status >= 500 ? ' (non-JSON body: ' + r.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) + ')' : ''} -> stored ${n}`; matrix[k] = (matrix[k] ?? 0) + 1; }
    await waitWeb();
    console.log(JSON.stringify({ scenario: label, writes: res.length, matrix, webAfter: (await fetch(`${url()}/`)).status, apiThroughWebAfter: (await client(url()).get('/instance/public')).status, invariants: invariants(DB, H) }));
  };
  await run('API process killed -9 and restarted behind nginx', async () => { await api.kill('SIGKILL'); await delay(600); api = await startApi({ port: 3348, db: DB, log: 'api-web.log' }); });
  await run('nginx container restarted', async () => { docker('restart', '-t', '2', NAME); });
  await run('API SIGTERM during writes (graceful stop)', async () => { await api.kill('SIGTERM'); await delay(600); api = await startApi({ port: 3348, db: DB, log: 'api-web.log' }); });
} finally { docker('rm', '-f', '-v', NAME); await api.kill(); }
