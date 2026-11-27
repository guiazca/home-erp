// Database storage exhausted: a THROWAWAY PostgreSQL whose data directory is a size-limited tmpfs (nothing touches the Mac disk).
// usage: QA_PG=home-erp-qa-concurrency-pgfull QA_DB=full node dbfull.mjs   (API on 3344, throwaway database published on 127.0.0.1:5448; the main QA container must be stopped)
import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { client, household, must, uniq } from './lib.mjs';
import { invariants } from './invariants.mjs';
import { startApi, dbUrl } from './apiproc.mjs';
const NAME = 'home-erp-qa-concurrency-pgfull', DB = 'full';
if (process.env.QA_PG !== NAME || process.env.QA_DB !== DB) throw new Error('run with QA_PG=' + NAME + ' QA_DB=' + DB);
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8' }).trim();
const psql = (q) => spawnSync('docker', ['exec', '-i', NAME, 'psql', '-U', 'qa', '-d', DB, '-AtqX'], { input: q, encoding: 'utf8' });
docker('run', '-d', '--name', NAME, '--tmpfs', '/var/lib/postgresql/data:rw,size=130m', '-p', '127.0.0.1:5448:5432', '-e', 'POSTGRES_USER=qa', '-e', 'POSTGRES_DB=full', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'POSTGRES_INITDB_ARGS=--wal-segsize=1', 'postgres:17-alpine', '-c', 'max_wal_size=32MB', '-c', 'min_wal_size=4MB');
let api;
try {
  for (let i = 0; i < 150; i++) { if (spawnSync('docker', ['exec', NAME, 'pg_isready', '-h', '127.0.0.1', '-U', 'qa', '-d', DB, '-q']).status === 0) break; await delay(200); }
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: '<repo>/apps/api', env: { ...process.env, DATABASE_URL: dbUrl(DB) }, stdio: 'ignore' });
  api = await startApi({ port: 3344, url: dbUrl(DB), env: { NODE_ENV: 'production', CORS_ORIGINS: 'http://127.0.0.1:3344' }, log: 'api-dbfull.log' });
  const hh = await household(api.base); const c = hh.c; const A = await hh.account('A'); const card = await hh.card();
  const df = () => docker('exec', NAME, 'df', '-m', '/var/lib/postgresql/data').split('\n').at(-1).trim().split(/\s+/).slice(1, 4).join('/');
  console.log(JSON.stringify({ label: 'fresh', usedMB: df() }));
  // fill the tmpfs from inside the database, leaving little room
  psql('create table qa_filler(x text);'); psql('alter table qa_filler alter column x set storage external;');
  for (let i = 0; i < 200; i++) { const r = psql("insert into qa_filler select repeat('f', 1000000);"); if (r.status !== 0 || /ERROR/.test(r.stderr)) { console.log(JSON.stringify({ label: 'filler stopped', after: i, error: r.stderr.slice(0, 160).trim(), usedMB: df() })); break; } }
  const writes = []; const ids = [];
  const op = (kind, d) => kind === 'inst' ? c.post('/transactions/installment-purchase', { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '48.00', installmentCount: 48, currency: 'EUR', purchaseDate: '2026-11-20', description: d }) : c.post('/transactions/expense', { accountId: A, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date: '2026-11-20', description: `${d} ${'y'.repeat(150)}` });
  for (let i = 0; i < 400; i++) { const kind = i % 4 === 0 ? 'inst' : 'expense'; const d = uniq(`full-${kind}`); const r = await op(kind, d); writes.push({ kind, d, r }); if (writes.filter((w) => w.r.status >= 500).length >= 12) break; if (!api.alive) break; }
  const matrix = {}; const samples = new Set();
  const alive = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', NAME], { encoding: 'utf8' }).stdout.trim();
  const reads = (await c.get('/accounts')).status; const health = await fetch(`${api.base}/health/ready`).then((x) => x.status).catch((e) => e.name);
  console.log(JSON.stringify({ label: 'while full', postgresRunning: alive, apiAlive: api.alive, readStatus: reads, health, usedMB: alive === 'true' ? df() : null }));
  for (const w of writes) if (w.r.status >= 500) samples.add(`${w.r.status} ${w.r.json?.title ?? w.r.text.slice(0, 60)} | ${w.r.json?.detail ?? ''}`);
  const pgLog = spawnSync('docker', ['logs', NAME], { encoding: 'utf8' }); const lines = `${pgLog.stdout}\n${pgLog.stderr}`.split('\n');
  console.log(JSON.stringify({ label: 'postgres log', noSpace: lines.filter((l) => /No space left/.test(l)).length, panic: lines.filter((l) => /PANIC/.test(l)).length, sample: lines.find((l) => /No space left/.test(l))?.slice(0, 200) }));
  // free space and check that nothing was left half written
  if (alive !== 'true') { console.log(JSON.stringify({ label: 'postgres exited while full (tmpfs content is lost on restart): atomicity cannot be checked', })); }
  else {
    const t = psql('truncate qa_filler;'); psql('checkpoint;'); console.log(JSON.stringify({ label: 'space freed', truncateError: t.stderr.trim().slice(0, 160), usedMB: df() }));
    let rec = null; for (let i = 0; i < 100; i++) { if ((await c.get('/accounts')).status === 200) { rec = i * 200; break; } await delay(200); }
    for (const w of writes) { const n = Number(psql(`select count(*) from transactions where description like '${w.d}%'`).stdout.trim()); const full = w.kind === 'inst' ? 48 : 1; const state = n === 0 ? 'none' : n === full ? 'full' : `PARTIAL ${n}/${full}`; const k = `${w.kind} ${w.r.status} -> ${state}`; matrix[k] = (matrix[k] ?? 0) + 1; }
    const after = await op('expense', uniq('after'));
    console.log(JSON.stringify({ label: 'outcome', apiRecoveredWithoutRestartMs: rec, writeAfter: after.status, matrix, invariants: invariants(DB, hh.id) }));
  }
  console.log(JSON.stringify({ label: 'client messages (production mode)', samples: [...samples].slice(0, 5) }));
  void client; void must;
} finally { await api?.kill(); docker('rm', '-f', '-v', NAME); }
