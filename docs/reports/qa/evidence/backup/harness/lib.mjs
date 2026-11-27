// Shared helpers of the backup auditor. Synthetic data only, isolated compose projects only.
// Environment: the one exported by harness/stack.sh.
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const A = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const SRC = path.join(A, 'src-head');
export const PROJECT = process.env.COMPOSE_PROJECT_NAME;
if (!/^home-erp-test(qa|upg)[a-z0-9]*$/.test(PROJECT ?? '')) {
  console.error('Refused: source harness/stack.sh first (project home-erp-testqa* / home-erp-testupg*).');
  process.exit(2);
}
export const BASE = `http://127.0.0.1:${process.env.WEB_PORT}`;
export const HOST_DIR = process.env.BACKUP_HOST_DIR;
export const envFile = Object.fromEntries(
  fs.readFileSync(process.env.ENV_FILE, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
export const { createClient, uniqueEmail, PASSWORD } = await import(path.join(SRC, 'scripts/lib/client.mjs'));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECRETS = ['POSTGRES_PASSWORD', 'SESSION_SECRET', 'BACKUP_AGENT_TOKEN', 'SYSTEM_INFO_TOKEN'].map((k) => envFile[k]).filter(Boolean);
export const mask = (s) => {
  let out = String(s);
  for (const v of SECRETS) out = out.split(v).join('***');
  return out
    .replace(/\$argon2[^\s'",|]+/g, '$argon2***')
    .replace(/(home_erp_session=)[^;\s"]+/g, '$1***')
    .replace(/(#(recuperar|convite)=)[A-Za-z0-9_-]+/g, '$1***')
    .replaceAll(PASSWORD, '***');
};
export const log = (...a) => console.log(mask(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')));

export const DC = ['compose', '-p', PROJECT, '-f', 'deploy/compose.prod.yaml'];
export const dc = (args, opts = {}) =>
  execFileSync('docker', [...DC, ...args], { encoding: 'utf8', cwd: SRC, maxBuffer: 256e6, stdio: ['pipe', 'pipe', 'pipe'], ...opts, env: { ...process.env, ...(opts.env ?? {}) } });
export const dcTry = (args, opts = {}) =>
  spawnSync('docker', [...DC, ...args], { encoding: 'utf8', cwd: SRC, maxBuffer: 256e6, ...opts, env: { ...process.env, ...(opts.env ?? {}) } });

/** SQL straight into PostgreSQL (no shell quoting: the query goes through stdin). */
export const sql = (q, db = envFile.POSTGRES_DB) =>
  dc(['exec', '-T', 'postgres', 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', envFile.POSTGRES_USER, '-d', db], { input: q }).trim();
export const sqlTry = (q, db = envFile.POSTGRES_DB) => {
  const r = dcTry(['exec', '-T', 'postgres', 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', envFile.POSTGRES_USER, '-d', db], { input: q });
  return { code: r.status, out: (r.stdout + r.stderr).trim() };
};
export const databases = () => sql('select datname from pg_database where not datistemplate order by 1', 'postgres').split('\n');

export const agentEnv = {
  HOME_ERP_MODE: 'direct', PGHOST: 'postgres', PGUSER: envFile.POSTGRES_USER, PGPASSWORD: envFile.POSTGRES_PASSWORD,
  PGDATABASE: envFile.POSTGRES_DB, FILES_DIR: '/data/files', OPERATION_LOCK: '/data/agent/operation.lock',
};
export const agentSh = (script, env = {}) =>
  dcTry(['exec', '-T', ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), 'backup-agent', 'bash', '-c', script]);

export const container = (svc) => `${PROJECT}-${svc}-1`;
export const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

export const recover = (name, opts = [], extraEnv = {}) => {
  const r = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', name, ...opts], {
    cwd: SRC, input: `RESTAURAR ${name}\n`, encoding: 'utf8', env: { ...process.env, ...extraEnv }, timeout: 500_000,
  });
  return { code: r.status, out: mask(r.stdout + r.stderr) };
};

export const maintenance = async () => (await createClient(BASE).raw('GET', '/maintenance').catch(() => null))?.json ?? { active: 'unreachable' };
export const waitUp = async (ms = 120_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await fetch(`${BASE}/api/v1/instance/public`).catch(() => null);
    if (r?.ok) return true;
    await sleep(700);
  }
  return false;
};

/** An administrator session that signs in again when a restore ended it. */
export async function adminClient(email) {
  const c = createClient(BASE);
  c.email = email;
  c.signIn = async () => {
    for (let i = 0; i < 90; i++) {
      const r = await c.post('/auth/login', { email, password: PASSWORD }).catch(() => ({ status: 0 }));
      if (r.status === 200) return 200;
      if (r.status === 401 || r.status === 429) return r.status;
      await sleep(1000);
    }
    return 0;
  };
  return c;
}
export async function freshAdmin() {
  const c = await adminClient(uniqueEmail('qa-admin'));
  const r = await c.post('/auth/register', { email: c.email, password: PASSWORD, displayName: 'Admin Sintetico' });
  if (r.status >= 300) throw new Error(`register: ${r.status} ${r.text}`);
  await c.signIn();
  return c;
}

export async function waitJob(c, id, ms = 300_000) {
  const end = Date.now() + ms;
  for (;;) {
    const r = await c.get(`/backup/jobs/${id}`).catch(() => ({ status: 0 }));
    if (r.status === 401) await c.signIn();
    if (r.json?.status && typeof r.json.status === 'string' && r.json.status !== 'running') return r.json;
    if (Date.now() > end) throw new Error(`timeout waiting for job ${id} (last HTTP ${r.status})`);
    await sleep(300);
  }
}
export async function backup(c) {
  const s = await c.post('/backup/backups');
  if (s.status !== 202) return { status: `http-${s.status}`, error: s.text };
  const j = await waitJob(c, s.json.id);
  return { ...j, name: j.backupName };
}
export async function jobOn(c, name, op, body = {}) {
  const s = await c.post(`/backup/backups/${name}/${op}`, body);
  if (s.status !== 202) return { status: `http-${s.status}`, error: s.text };
  return waitJob(c, s.json.id);
}
export async function restore(c, name, acknowledge = []) {
  const s = await c.post(`/backup/backups/${name}/restore`, { confirm: `RESTAURAR ${name}`, password: PASSWORD, acknowledge });
  if (s.status !== 202) return { status: `http-${s.status}`, error: s.text };
  await sleep(1500);
  const end = Date.now() + 400_000;
  while (Date.now() < end && (await maintenance()).active === true) await sleep(700);
  await sleep(800);
  await c.signIn();
  return waitJob(c, s.json.id);
}
export const listBackups = async (c) => (await c.get('/backup/backups')).json;

// ---------------------------------------------------------------------------
// Independent oracle: everything is derived from the PostgreSQL catalog.
export const tables = (db) =>
  sql(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') order by 1`, db).split('\n').filter(Boolean);

export function tableDigests(db) {
  const list = tables(db);
  const q = list.map((t) => `select '${t}', count(*), md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) from public."${t}" x`).join(' union all ') + ' order by 1';
  return Object.fromEntries(sql(q, db).split('\n').map((l) => { const [t, n, h] = l.split('|'); return [t, `${n}:${h}`]; }));
}
/** Rows of one table as JSON strings, to explain a digest difference. */
export const rows = (t, db) => sql(`select to_jsonb(x)::text from public."${t}" x order by x::text`, db).split('\n').filter(Boolean);

const SCHEMA_QUERIES = {
  columns: `select table_name, column_name, data_type, udt_name, is_nullable, coalesce(column_default,''), coalesce(numeric_precision,0), coalesce(numeric_scale,0) from information_schema.columns where table_schema='public' order by 1,2`,
  constraints: `select conrelid::regclass::text, conname, contype, convalidated, condeferrable, pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace order by 1,2`,
  indexes: `select schemaname, tablename, indexname, indexdef from pg_indexes where schemaname='public' order by 2,3`,
  invalidIndexes: `select indexrelid::regclass::text from pg_index where not indisvalid or not indisready order by 1`,
  triggers: `select tgrelid::regclass::text, tgname, tgenabled, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal order by 1,2`,
  functions: `select p.proname, md5(pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p') order by 1,2`,
  enums: `select t.typname, string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e join pg_type t on t.oid=e.enumtypid group by 1 order by 1`,
  views: `select viewname, md5(definition) from pg_views where schemaname='public' order by 1`,
  sequences: `select schemaname, sequencename, data_type, start_value, increment_by, coalesce(last_value,-1) from pg_sequences order by 1,2`,
  extensions: `select extname, extversion from pg_extension order by 1`,
  ownership: `select c.relname, pg_get_userbyid(c.relowner), coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace order by 1`,
  database: `select pg_encoding_to_char(encoding), datcollate, datctype, datallowconn, datconnlimit from pg_database where datname=current_database()`,
  dbSettings: `select coalesce(string_agg(array_to_string(setconfig, ';'), '|'), '') from pg_db_role_setting s join pg_database d on d.oid=s.setdatabase where d.datname=current_database()`,
};
export const schemaSnapshot = (db) => Object.fromEntries(Object.entries(SCHEMA_QUERIES).map(([k, q]) => [k, sql(q, db)]));

export function filesSnapshot() {
  const r = agentSh(`cd /data/files && find . -mindepth 1 -type f ! -path './.*' -print0 | sort -z | xargs -0 -r sha256sum; echo '--modes'; find . -mindepth 1 ! -path './.*' -printf '%M %u:%g %p\\n' | sort -k3`);
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}
export const snapshot = (db) => ({ data: tableDigests(db), schema: schemaSnapshot(db), files: filesSnapshot() });

export function diffSnapshots(a, b) {
  const out = [];
  for (const t of new Set([...Object.keys(a.data), ...Object.keys(b.data)])) if (a.data[t] !== b.data[t]) out.push(`data:${t} ${a.data[t]} -> ${b.data[t]}`);
  for (const k of Object.keys(a.schema)) if (a.schema[k] !== b.schema[k]) out.push(`schema:${k}`);
  if (a.files !== b.files) out.push('files');
  return out;
}

// ---------------------------------------------------------------------------
export function checker(title) {
  let pass = 0;
  const failures = [];
  const results = [];
  return {
    section: (s) => log(`\n== ${s}`),
    check(label, expected, actual) {
      const ok = JSON.stringify(expected) === JSON.stringify(actual);
      results.push({ label, ok, expected, actual });
      if (ok) { pass++; log(`  ok   ${label} (${JSON.stringify(actual)})`); }
      else { failures.push(label); log(`  FAIL ${label}\n       expected: ${JSON.stringify(expected)}\n       actual:   ${JSON.stringify(actual)}`); }
      return ok;
    },
    done(exit = true) {
      log(`\n${pass} passed, ${failures.length} failed — ${title}`);
      if (exit) process.exit(failures.length ? 1 : 0);
      return { pass, failures, results };
    },
  };
}
export { spawn, spawnSync, fs, path };
