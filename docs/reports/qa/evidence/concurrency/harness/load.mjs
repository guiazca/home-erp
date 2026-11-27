// Bounded concurrent load (<=50) with the pool sizes that matter; classifies every 5xx from the API log.
// usage: node load.mjs [seed]   (API on 3344, database "load")
import { readFileSync, writeFileSync } from 'node:fs';
import { uptime, loadavg, cpus } from 'node:os';
import { household, uniq, one, sql, rng, tally } from './lib.mjs';
import { invariants } from './invariants.mjs';
import { startApi, dbUrl, ROOT } from './apiproc.mjs';
const DB = 'load', SEED = Number(process.argv[2] ?? 5150);
const pct = (xs, p) => xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];
const configs = [['connection_limit=10 (as in the QA brief)', 'connection_limit=10'], ['no connection_limit (as in deploy/gen-secrets.sh and .env.example style)', '']];
for (const [label, params] of configs) {
  const rand = rng(SEED);
  const log = `api-load-${params ? 'cl10' : 'default'}.log`; writeFileSync(`${ROOT}${log}`, '');
  const api = await startApi({ port: 3344, url: dbUrl(DB, params), log });
  const hh = await household(api.base); const c = hh.c; const H = hh.id; const A = await hh.account('A'), B = await hh.account('B');
  const cards = []; for (let i = 0; i < 4; i++) cards.push(await hh.card());
  const date = '2026-11-20';
  const base = () => ({ amount: `${1 + Math.floor(rand() * 30)}.${String(Math.floor(rand() * 100)).padStart(2, '0')}`, currency: 'EUR', date, description: uniq('load') });
  const kinds = {
    expense: () => c.post('/transactions/expense', { ...base(), accountId: A, categoryId: hh.expenseCat }),
    cardExpenseSameCard: () => c.post('/transactions/expense', { ...base(), cardId: cards[0].id, categoryId: hh.expenseCat }),
    transfer: () => c.post('/transactions/transfer', { ...base(), fromAccountId: A, toAccountId: B }),
    installment12: () => c.post('/transactions/installment-purchase', { cardId: cards[1 + Math.floor(rand() * 3)].id, categoryId: hh.expenseCat, totalAmount: '120.00', installmentCount: 12, currency: 'EUR', purchaseDate: date, description: uniq('li') }),
    dashboard: () => c.get('/dashboard'),
    list: () => c.get('/transactions?limit=200'),
  };
  const MAX = Number(process.env.QA_MAX_PARALLEL ?? 20); // host under memory pressure: bounded well below 50
  const scenarios = [
    [`${MAX} parallel plain expenses x3`, MAX, 3, ['expense']],
    [`${MAX} parallel purchases on ONE card x2`, MAX, 2, ['cardExpenseSameCard']],
    ['5 parallel installment 12x x2', 5, 2, ['installment12']],
    [`${MAX} parallel mixed read/write x3`, MAX, 3, Object.keys(kinds)],
  ];

  for (const [name, n, waves, use] of scenarios) {
    const results = []; let maxConn = 0; let sampling = true;
    const sampler = (async () => { const { setTimeout: delay } = await import('node:timers/promises'); while (sampling) { maxConn = Math.max(maxConn, Number(one(`select count(*) from pg_stat_activity where datname='${DB}' and pid<>pg_backend_pid()`, DB))); await delay(150); } })();
    for (let w = 0; w < waves; w++) results.push(...await Promise.all(Array.from({ length: n }, (_, i) => { const k = use[(i + w) % use.length]; return kinds[k]().then((r) => ({ ...r, k })); })));
    sampling = false; await sampler;
    const bad = results.filter((r) => r.status >= 500 || r.status === 0);
    const inv = invariants(DB, H);
    console.log(JSON.stringify({ config: label, scenario: name, requests: results.length, statuses: tally(results), fiveXxByKind: bad.reduce((a, r) => ((a[r.k] = (a[r.k] ?? 0) + 1), a), {}), p50ms: pct(results.map((r) => r.ms), 50), p95ms: pct(results.map((r) => r.ms), 95), maxms: pct(results.map((r) => r.ms), 100), maxDbConnections: maxConn, loadavg1: Number(loadavg()[0].toFixed(1)), cpus: cpus().length, invariantViolations: inv }));
  }
  await api.kill();
  const classes = {};
  for (const line of readFileSync(`${ROOT}${log}`, 'utf8').split('\n')) {
    if (!line.includes('unhandled_error')) continue;
    const m = line.match(/\{"msg":"unhandled_error".*\}/); if (!m) continue;
    let j; try { j = JSON.parse(m[0]); } catch { continue; }
    const e = j.error;
    const cls = /Unable to start a transaction/.test(e) ? 'P2028 unable to start transaction (maxWait 2s: pool busy)' : /expired transaction|Transaction already closed/.test(e) ? 'P2028 interactive transaction exceeded 5s timeout' : /Timed out fetching a new connection/.test(e) ? 'P2024 pool timeout (10s)' : /deadlock|40P01/i.test(e) ? '40P01 deadlock' : /could not serialize|P2034/.test(e) ? 'P2034/serialisation' : /too many clients/i.test(e) ? 'too many clients' : /reach database server|P1001/.test(e) ? 'P1001' : /P2028/.test(e) ? 'P2028 other' : e.replace(/\s+/g, ' ').slice(-140);
    classes[cls] = (classes[cls] ?? 0) + 1;
  }
  console.log(JSON.stringify({ config: label, classified5xx: classes }));
}
void uptime; void sql;
