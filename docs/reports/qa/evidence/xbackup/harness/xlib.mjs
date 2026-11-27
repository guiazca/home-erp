// Shared harness (cross-review of backup/restore). Synthetic data only, loopback only.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, PASSWORD } from './client.mjs';
export { createClient, PASSWORD };
export const X = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ADMIN = 'admin@exemplo.local';

export function stack(n, ver) {
  if (!/^[0-9]$/.test(String(n))) throw new Error('bad stack');
  const P = `home-erp-testqaxb${n}`, D = `${X}/stacks/${P}`, sh = `${X}/harness/stack.sh`;
  const BASE = `http://127.0.0.1:${18400 + Number(n)}`;
  const dc = (...a) => execFileSync(sh, [String(n), ver, 'dc', ...a], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  const dcRaw = (a, o = {}) => spawnSync(sh, [String(n), ver, 'dc', ...a], { encoding: 'utf8', maxBuffer: 64 << 20, ...o });
  const sql = (q, db = 'homeerp') => execFileSync(sh, [String(n), ver, 'dc', 'exec', '-T', 'postgres', 'psql', '-X', '-U', 'homeerp', '-d', db, '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { encoding: 'utf8', input: q, maxBuffer: 64 << 20 }).trim();
  const trySql = (q, db) => { try { return sql(q, db); } catch (e) { return `ERR ${String(e.stderr || e.message).trim().split('\n')[0]}`; } };
  const dbs = () => trySql("select datname || ' allowconn=' || datallowconn from pg_database where not datistemplate order by 1", 'postgres');
  // Same environment the service/recover.sh give the scripts.
  const agentPrelude = 'export HOME_ERP_MODE=direct PGHOST=postgres PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD" PGDATABASE="$POSTGRES_DB" OPERATION_LOCK=/data/agent/operation.lock MAINTENANCE_FILE=/data/agent/maintenance.json FILES_DIR=/data/files; ';
  const agent = (script, env = {}) => dcRaw(['exec', '-T', ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), 'backup-agent', 'bash', '-c', agentPrelude + script]);
  const backupsDir = `${D}/backups`;
  const listDir = () => fs.readdirSync(backupsDir).sort();
  return { n, ver, P, D, BASE, dc, dcRaw, sql, trySql, dbs, agent, agentPrelude, backupsDir, listDir };
}

export async function login(base, email = ADMIN, password = PASSWORD) {
  const c = createClient(base);
  const r = await c.post('/auth/login', { email, password });
  c.loginStatus = r.status;
  return c;
}

export async function waitJob(client, id, ms = 600_000) {
  const end = Date.now() + ms;
  for (;;) {
    const r = await client.get(`/backup/jobs/${id}`);
    if (r.json && typeof r.json.status === 'string' && r.json.status !== 'running') return r.json;
    if (r.status === 401) await client.post('/auth/login', { email: ADMIN, password: PASSWORD });
    if (Date.now() > end) throw new Error('job timeout ' + id);
    await sleep(250);
  }
}

export async function job(client, urlPath, body = {}) {
  const r = await client.post(urlPath, body);
  if (r.status !== 202) throw new Error(`${urlPath}: ${r.status} ${r.text}`);
  return waitJob(client, r.json.id);
}

// Registers the admin (first user), one EUR account, and one imported CSV (stored file).
export async function setup(s) {
  const c = createClient(s.BASE);
  const r = await c.post('/auth/register', { email: ADMIN, password: PASSWORD, displayName: 'Admin QA' });
  if (r.status > 201) throw new Error(`register ${r.status} ${r.text}`);
  const cats = (await c.get('/categories/flat')).json;
  const exp = cats.find((x) => x.type === 'EXPENSE' && x.parentId);
  const inc = cats.find((x) => x.type === 'INCOME' && x.parentId);
  const acc = (await c.post('/accounts', { name: 'Conta QA', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' })).json;
  const ctx = { client: c, accountId: acc.id, expenseCategory: exp.id, incomeCategory: inc.id };
  await importCsv(ctx, 'seed.csv', 3, 'SEED');
  return ctx;
}

export async function context(s) {
  const c = await login(s.BASE);
  const cats = (await c.get('/categories/flat')).json;
  const accs = (await c.get('/accounts')).json;
  return { client: c, accountId: (Array.isArray(accs) ? accs : accs.accounts ?? accs.items)[0].id, expenseCategory: cats.find((x) => x.type === 'EXPENSE' && x.parentId).id, incomeCategory: cats.find((x) => x.type === 'INCOME' && x.parentId).id };
}

export function expense(ctx, description, amount = '1.23') {
  return ctx.client.post('/transactions/expense', { accountId: ctx.accountId, categoryId: ctx.expenseCategory, amount, currency: 'EUR', date: '2026-11-01', description });
}

export async function importCsv(ctx, filename, lines, tag, confirm = true) {
  const csv = 'Data;Descricao;Debito;Credito\n' + Array.from({ length: lines }, (_, i) => `0${(i % 8) + 1}/03/2026;${tag} LINHA ${i};${i + 1},${10 + (i % 80)};`).join('\n');
  const imp = await ctx.client.post('/imports', { accountId: ctx.accountId, filename, content: csv, mapping: { date: 'Data', description: 'Descricao', debit: 'Debito', credit: 'Credito', dateFormat: 'DMY', decimalSeparator: ',' } });
  if (imp.status > 201) return { status: imp.status, text: imp.text };
  if (!confirm) return { status: imp.status, json: imp.json };
  const sel = imp.json.records.filter((x) => x.errors.length === 0 && x.verdict === 'NEW').map((x) => ({ recordId: x.id, categoryId: ctx.expenseCategory }));
  const conf = await ctx.client.post(`/imports/${imp.json.batchId}/confirm`, { selections: sel });
  return { status: conf.status, json: conf.json };
}

// Bulk synthetic ledger rows (balanced: account posting + category posting), deterministic.
export function bulkSeed(s, ctx, n) {
  s.sql(`
  with h as (select "householdId" hid from financial_accounts where id='${ctx.accountId}'),
  g as (select i, md5('qaxb-tx-'||i)::uuid tid from generate_series(1,${n}) i),
  t as (insert into transactions (id,"householdId",kind,description,date,"updatedAt")
        select g.tid, h.hid, 'EXPENSE', 'Carga sintetica '||g.i, date '2020-01-01' + (g.i % 2000), now() from g, h returning id)
  insert into postings (id,"transactionId","accountId","categoryId",amount,currency)
  select md5('qaxb-pa-'||g.i)::uuid, g.tid, '${ctx.accountId}'::uuid, null, -((g.i % 9000)+1)/100.0, 'EUR' from g join t on t.id=g.tid
  union all
  select md5('qaxb-pc-'||g.i)::uuid, g.tid, null, '${ctx.expenseCategory}'::uuid, ((g.i % 9000)+1)/100.0, 'EUR' from g join t on t.id=g.tid;
  analyze;`);
}

export const COUNT_SQL = `select 'users', count(*) from users union all select 'households', count(*) from households union all select 'financial_accounts', count(*) from financial_accounts union all select 'transactions', count(*) from transactions union all select 'postings', count(*) from postings union all select 'import_batches', count(*) from import_batches union all select 'file_objects', count(*) from file_objects order by 1`;
