// QA-001 performance harness: shared helpers. Synthetic data only, loopback only.
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, appendFileSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

export const SP = '$SP';
export const DIR = `${SP}/agents/perf`;
export const REPO = '<repo>';
export const PG = 'home-erp-qa-perf-pg';
export const PG_PORT = 5449;
export const API_PORT = 3355;
export const BASE = `http://127.0.0.1:${API_PORT}`;
export const PASSWORD = 'qa-perf-synthetic-password-123';
export const ADMIN = 'qa-perf-admin@exemplo.local';
export const dbUrl = (db) => `postgresql://qa@127.0.0.1:${PG_PORT}/${db}?schema=public&connection_limit=10`;
mkdirSync(`${DIR}/evidence`, { recursive: true });
mkdirSync(`${DIR}/logs`, { recursive: true });

/* ---------- database (through docker exec into OUR container only) ---------- */
export function psql(db, sql, { input } = {}) {
  const args = ['exec', ...(input !== undefined ? ['-i'] : []), PG, 'psql', '-U', 'qa', '-d', db, '-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', sql];
  return execFileSync('docker', args, { input, maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' }).replace(/\n$/, '');
}
export const rows = (db, sql) => { const o = psql(db, sql); return o ? o.split('\n').map((l) => l.split('\t')) : []; };
export const one = (db, sql) => rows(db, sql)[0]?.[0];

export function statsReset(db) { psql(db, 'select pg_stat_statements_reset()'); }
/** Statements of this database, without the harness' own pg_stat queries. */
export function statsRead(db, limit = 60) {
  const raw = psql(db, `select coalesce(json_agg(t),'[]') from (
    select calls, round(total_exec_time::numeric,3) exec_ms, round(total_plan_time::numeric,3) plan_ms,
           round(mean_exec_time::numeric,3) mean_ms, round(max_exec_time::numeric,3) max_ms, rows,
           shared_blks_hit hit, shared_blks_read read, regexp_replace(query, '\\s+', ' ', 'g') query
    from pg_stat_statements s join pg_database d on d.oid = s.dbid
    where d.datname = current_database() and query not ilike '%pg_stat_statements%'
    order by total_exec_time + total_plan_time desc limit ${limit}) t`);
  return JSON.parse(raw);
}
export function statsTotals(db) {
  const [r] = rows(db, `select coalesce(sum(calls),0), coalesce(sum(total_exec_time),0), coalesce(sum(total_plan_time),0), coalesce(sum(rows),0)
    from pg_stat_statements s join pg_database d on d.oid = s.dbid where d.datname = current_database() and query not ilike '%pg_stat_statements%'`);
  return { calls: Number(r[0]), execMs: Number(r[1]), planMs: Number(r[2]), rows: Number(r[3]) };
}

/* ---------- API process (event driven readiness, no polling) ---------- */
export function startApi(db, { nodeEnv = 'production', tag = db } = {}) {
  const log = createWriteStream(`${DIR}/logs/api-${tag}.log`, { flags: 'a' });
  const proc = spawn(process.execPath, ['dist/main.js'], {
    cwd: `${REPO}/apps/api`,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: `${DIR}/tmp`,
      DATABASE_URL: dbUrl(db), API_PORT: String(API_PORT), NODE_ENV: nodeEnv, COOKIE_SECURE: 'false',
      SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef', STORAGE_DIR: `${DIR}/files/${db}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let buffer = '';
  const ready = new Promise((resolve, reject) => {
    const fail = (why) => reject(new Error(`API did not start: ${why}\n${buffer.slice(-2000)}`));
    const watch = (chunk) => {
      log.write(chunk);
      if (buffer !== null) {
        buffer += chunk;
        if (buffer.includes('API em http')) { resolve(); buffer = null; }
      }
    };
    proc.stdout.on('data', watch);
    proc.stderr.on('data', watch);
    proc.once('exit', (c) => { if (buffer !== null) fail(`exit ${c}`); });
  });
  const stop = () => new Promise((resolve) => {
    if (proc.exitCode !== null || proc.signalCode) return resolve();
    proc.once('exit', () => { log.end(); resolve(); });
    proc.kill('SIGTERM');
  });
  return { proc, pid: proc.pid, ready, stop };
}
export const rssMb = (pid) => Math.round(Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()) / 102.4) / 10;

/* ---------- HTTP client with timing ---------- */
export function client(base = BASE) {
  let cookie = '';
  async function raw(method, path, body) {
    const t0 = performance.now();
    let res, buf;
    try {
      res = await fetch(`${base}/api/v1${path}`, {
        method,
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      buf = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      return { status: 0, ms: performance.now() - t0, bytes: 0, json: null, text: String(e.cause?.code ?? e.message) };
    }
    const ms = performance.now() - t0;
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = buf.toString('utf8');
    let json = null;
    if ((res.headers.get('content-type') ?? '').includes('json')) { try { json = JSON.parse(text); } catch { /* not json */ } }
    return { status: res.status, ms, bytes: buf.length, json, text };
  }
  return {
    raw,
    get: (p) => raw('GET', p),
    post: (p, b) => raw('POST', p, b ?? {}),
    patch: (p, b) => raw('PATCH', p, b ?? {}),
    put: (p, b) => raw('PUT', p, b ?? {}),
    del: (p, b) => raw('DELETE', p, b),
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
  };
}
export async function must(promise, label) {
  const r = await promise;
  if (r.status < 200 || r.status > 299) throw new Error(`${label}: HTTP ${r.status} ${r.text.slice(0, 400)}`);
  return r.json;
}
export async function login(api) {
  await must(api.post('/auth/login', { email: ADMIN, password: PASSWORD }), 'login');
}

/* ---------- statistics ---------- */
export function summary(values) {
  const s = [...values].sort((a, b) => a - b);
  const q = (p) => (s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] : 0);
  const r = (v) => Math.round(v * 10) / 10;
  return { n: s.length, p50: r(q(50)), p95: r(q(95)), p99: r(q(99)), max: r(s.at(-1) ?? 0), mean: r(s.reduce((a, b) => a + b, 0) / (s.length || 1)) };
}

/* ---------- host noise ---------- */
export function host(label, ownPids = []) {
  const sh = (c, a) => execFileSync(c, a, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const load = sh('sysctl', ['-n', 'vm.loadavg']).trim();
  const swap = sh('sysctl', ['-n', 'vm.swapusage']).replace(/ *\(encrypted\)/, '').trim();
  let memFree = '';
  try { memFree = sh('memory_pressure', []).split('\n').find((l) => l.includes('free percentage'))?.split(': ')[1] ?? ''; } catch { /* unavailable */ }
  const diskGb = Number(sh('df', ['-g', '/System/Volumes/Data']).split('\n')[1].split(/\s+/)[3]);
  const own = new Set([process.pid, ...ownPids].map(Number));
  const procs = sh('ps', ['-Ao', 'pid=,ppid=,pcpu=,comm=']).split('\n').filter(Boolean).map((l) => {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/);
    return m && { pid: +m[1], ppid: +m[2], cpu: +m[3], comm: m[4] };
  }).filter(Boolean);
  // "Foreign" = not the harness, not its children, not the Docker VM that hosts our database, not this session's agent runtime.
  const foreign = procs.filter((p) => !own.has(p.pid) && !own.has(p.ppid) && !/Virtualization|com\.docker|Docker|claude|\/ps$|^ps$|memory_pressure|headless/i.test(p.comm));
  const top = foreign.sort((a, b) => b.cpu - a.cpu).slice(0, 4).filter((p) => p.cpu >= 5).map((p) => `${p.comm.split('/').pop()}:${p.cpu}`);
  const foreignCpu = Math.round(foreign.reduce((a, p) => a + p.cpu, 0));
  const vmCpu = Math.round(procs.filter((p) => /Virtualization/.test(p.comm)).reduce((a, p) => a + p.cpu, 0));
  const entry = { at: new Date().toISOString(), label, load, swap, memFree, diskGb, foreignCpu, vmCpu, top };
  appendFileSync(`${DIR}/evidence/host.jsonl`, JSON.stringify(entry) + '\n');
  if (diskGb < 15) throw new Error(`STOP: only ${diskGb} GiB of disk left`);
  const pct = Number(memFree.replace('%', ''));
  if (memFree && pct < 8) throw new Error(`STOP: only ${memFree} memory free`);
  return entry;
}

/* ---------- results ---------- */
export function saveJson(name, data) { writeFileSync(`${DIR}/evidence/${name}`, JSON.stringify(data, null, 1)); }
export const loadJson = (name) => (existsSync(`${DIR}/evidence/${name}`) ? JSON.parse(readFileSync(`${DIR}/evidence/${name}`, 'utf8')) : null);

/* ---------- exact money: BigInt micro units ---------- */
export function micro(v) {
  const m = String(v).trim().match(/^(-?)(\d+)(?:\.(\d{1,6})0*)?$/);
  if (!m) throw new Error(`not a decimal: ${v}`);
  const n = BigInt(m[2]) * 1000000n + BigInt((m[3] ?? '').padEnd(6, '0') || '0');
  return m[1] ? -n : n;
}
export function dec(n) {
  const neg = n < 0n; const a = neg ? -n : n;
  return `${neg ? '-' : ''}${a / 1000000n}.${String(a % 1000000n).padStart(6, '0')}`;
}
export const cents = (c) => dec(BigInt(c) * 10000n);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
