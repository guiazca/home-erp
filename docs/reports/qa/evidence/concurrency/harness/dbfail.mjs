// Own PostgreSQL container paused / stopped / restarted / backends terminated during writes and reads.
// usage: node dbfail.mjs [rounds-per-mode]   (API on 3344, database "dbfail"). Only touches the container named in QA_PG.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { household, must, sql, one, uniq, rng, PG } from './lib.mjs';
import { invariants } from './invariants.mjs';
import { startApi } from './apiproc.mjs';
if (PG !== 'home-erp-qa-concurrency-pg') throw new Error('refusing to touch a container that is not mine');
const ROUNDS = Number(process.argv[2] ?? 5), DB = 'dbfail';
const rand = rng(99001);
const docker = async (...a) => { const p = spawn('docker', a, { stdio: 'ignore' }); await once(p, 'exit'); if (p.exitCode) throw new Error(`docker ${a[0]} failed`); };
const dbUp = async () => { for (let i = 0; i < 150; i++) { try { sql('select 1', DB); return; } catch { await delay(200); } } throw new Error('db did not come back'); };
const api = await startApi({ port: 3344, db: DB, log: 'api-dbfail.log' });
const hh = await household(api.base); const c = hh.c; const H = hh.id; const A = await hh.account('A'), B = await hh.account('B'); const card = await hh.card();
const date = '2026-11-20';
const ops = () => {
  const d = uniq('dbf');
  return [
    { d, n: 1, run: () => c.post('/transactions/expense', { accountId: A, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date, description: `${d}` }) },
    (() => { const x = uniq('dbi'); return { d: x, n: 36, run: () => c.post('/transactions/installment-purchase', { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '36.00', installmentCount: 36, currency: 'EUR', purchaseDate: date, description: x }) }; })(),
    (() => { const x = uniq('dbt'); return { d: x, n: 1, run: () => c.post('/transactions/transfer', { fromAccountId: A, toAccountId: B, amount: '1.00', currency: 'EUR', date, description: x }) }; })(),
  ];
};
const found = (d) => Number(one(`select count(*) from transactions where "householdId"='${H}' and description like '${d}%'`, DB));
const modes = {
  'pause 3s': { during: async () => { await docker('pause', PG); await delay(3000); await docker('unpause', PG); } },
  'pause 12s': { during: async () => { await docker('pause', PG); await delay(12000); await docker('unpause', PG); } },
  'stop 3s then start': { during: async () => { await docker('stop', '-t', '0', PG); await delay(3000); await docker('start', PG); } },
  'restart (fast shutdown)': { during: async () => { await docker('restart', '-t', '5', PG); } },
  'docker kill (crash) then start': { during: async () => { await docker('kill', PG); await delay(1000); await docker('start', PG); } },
  'terminate all backends': { during: async () => { sql(`select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid<>pg_backend_pid()`, DB); } },
};
for (const [mode, m] of Object.entries(modes)) {
  if (process.env.ONLY && !mode.includes(process.env.ONLY)) continue;
  const o = { mode, rounds: 0, writeResults: {}, readResultsDuring: {}, healthDuring: {}, violations: [], recoveryMs: [], apiStayedAlive: true, maxClientWaitMs: 0, detailSamples: {} };
  for (let r = 0; r < ROUNDS; r++) {
    await dbUp();
    const batch = [...ops(), ...ops(), ...ops()];
    const inflight = batch.map(async (op) => { await delay(Math.floor(rand() * 150)); return { op, res: await op.run() }; });
    await delay(30 + Math.floor(rand() * 200));
    let during = true;
    const probes = (async () => { const reads = []; while (during) { reads.push(c.get('/accounts')); reads.push(fetch(`${api.base}/health/ready`, { signal: AbortSignal.timeout(20000) }).then((x) => ({ health: x.status })).catch((e) => ({ health: e.name }))); await delay(700); } return Promise.all(reads); })();
    await m.during(); during = false;
    const upAt = Date.now(); await dbUp();
    const writes = await Promise.all(inflight);
    for (const p of await probes) { if ('health' in p) o.healthDuring[p.health] = (o.healthDuring[p.health] ?? 0) + 1; else { const k = `${p.status} ${p.json?.title ?? p.text.slice(0, 40)}`; o.readResultsDuring[k] = (o.readResultsDuring[k] ?? 0) + 1; if (p.status >= 500) o.detailSamples[String(p.json?.detail ?? p.text).slice(0, 120)] = 1; } }
    // recovery without restarting the API
    let rec = null; for (let i = 0; i < 150; i++) { const x = await c.get('/accounts'); if (x.status === 200) { rec = Date.now() - upAt; break; } await delay(200); }
    if (rec === null) { o.violations.push(`r${r}: API did not recover`); break; }
    o.recoveryMs.push(rec);
    await delay(1500);
    for (const { op, res } of writes) {
      const n = found(op.d); const state = n === 0 ? 'none' : n === op.n ? 'full' : `PARTIAL ${n}/${op.n}`;
      const k = `${res.status} -> ${state}`; o.writeResults[k] = (o.writeResults[k] ?? 0) + 1; o.maxClientWaitMs = Math.max(o.maxClientWaitMs, res.ms);
      if (res.status >= 500) o.detailSamples[String(res.json?.detail).replace(/\s+/g, ' ').slice(0, 160)] = 1;
      if (state.startsWith('PARTIAL')) o.violations.push(`r${r}: partial ${n}/${op.n}`);
      if (res.status < 300 && res.status > 0 && state !== 'full') o.violations.push(`r${r}: success reported, data ${state}`);
    }
    const inv = invariants(DB, H); if (inv.length) o.violations.push(`r${r}: ${inv.join(' | ')}`);
    o.rounds++;
  }
  o.apiStayedAlive = api.alive; o.violations = o.violations.slice(0, 10); o.detailSamples = Object.keys(o.detailSamples).slice(0, 8);
  console.log(JSON.stringify(o));
}
await api.kill();
