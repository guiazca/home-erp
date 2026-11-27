// QA-001 concurrency harness helpers. Synthetic data only; loopback only. No application code imported.
import { spawnSync } from 'node:child_process';

export const API = process.argv[2] ?? 'http://127.0.0.1:3348';
export const PG = process.env.QA_PG ?? 'home-erp-qa-concurrency-pg';
export const DB = process.env.QA_DB ?? 'main';
export const PASSWORD = 'palavra-passe-sintetica-qa-123';

export function sql(query, db = DB) {
  const r = spawnSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', db, '-AtqX', '-F', '|', '-v', 'ON_ERROR_STOP=1'], { input: query, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`psql: ${r.stderr}`);
  return r.stdout.split('\n').filter(Boolean).map((l) => l.split('|'));
}
/** Several SELECTs in one psql round trip. */
export function sqlMany(queries, db = DB) {
  const rows = sql(queries.map((q, i) => `select '@@${i}';\n${q};`).join('\n'), db);
  const out = queries.map(() => []); let cur = -1;
  for (const r of rows) { if (r.length === 1 && r[0].startsWith('@@')) cur = Number(r[0].slice(2)); else out[cur].push(r); }
  return out;
}
export const one = (q, db) => sql(q, db)[0]?.[0];

export function client(base = API) {
  let cookie = '';
  async function raw(method, path, body, headers = {}) {
    const started = Date.now();
    try {
      const res = await fetch(`${base}/api/v1${path}`, {
        method,
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(40000),
      });
      const set = res.headers.getSetCookie?.() ?? [];
      if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
      return { status: res.status, json, text, ms: Date.now() - started };
    } catch (e) {
      return { status: 0, json: null, text: String(e.cause?.code ?? e.name), ms: Date.now() - started };
    }
  }
  return {
    raw, base,
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
    clone(b = base) { const c = client(b); c.cookie = cookie; return c; },
    get: (p) => raw('GET', p),
    post: (p, b) => raw('POST', p, b ?? {}),
    patch: (p, b) => raw('PATCH', p, b ?? {}),
    put: (p, b) => raw('PUT', p, b ?? {}),
    del: (p, b) => raw('DELETE', p, b),
  };
}

export function must(r, label) {
  if (r.status < 200 || r.status >= 300) throw new Error(`${label}: ${r.status} ${r.text.slice(0, 300)}`);
  return r.json;
}

let seq = 0;
export const uniq = (p = 'q') => `${p}-${process.pid}-${Date.now().toString(36)}-${++seq}`;
export const today = () => new Date().toISOString().slice(0, 10);

/** A fresh household. The first one on an empty instance is the administrator. */
export async function household(base = API) {
  const c = client(base);
  const email = `${uniq('conc')}@exemplo.local`;
  must(await c.post('/auth/register', { email, password: PASSWORD, displayName: 'Pessoa Sintética' }), 'register');
  must(await c.post('/auth/login', { email, password: PASSWORD }), 'login');
  const me = must(await c.get('/auth/me'), 'me');
  const cats = must(await c.get('/categories/flat'), 'cats');
  const hh = {
    c, email, me,
    expenseCat: cats.find((x) => x.type === 'EXPENSE').id,
    expenseCat2: cats.filter((x) => x.type === 'EXPENSE')[1].id,
    expenseCats: cats.filter((x) => x.type === 'EXPENSE').map((x) => x.id),
    incomeCat: cats.find((x) => x.type === 'INCOME').id,
    id: one(`select m."householdId" from household_memberships m join users u on u.id=m."userId" where u.email='${email}'`),
    async account(name = uniq('acc'), currency = 'EUR', opening = '100000') {
      return must(await c.post('/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency, openingBalance: opening }), 'account').id;
    },
    async card(name = uniq('card'), currency = 'EUR') {
      const card = must(await c.post('/cards', { name, currency, closingDay: 20, dueDay: 28, creditLimit: '100000' }), 'card');
      return card;
    },
    async expense(accountId, amount = '10.00', date = today(), extra = {}) {
      return must(await c.post('/transactions/expense', { accountId, categoryId: hh.expenseCat, amount, currency: 'EUR', date, description: uniq('exp'), ...extra }), 'expense').id;
    },
    async cardExpense(cardId, amount = '10.00', date = today()) {
      return must(await c.post('/transactions/expense', { cardId, categoryId: hh.expenseCat, amount, currency: 'EUR', date, description: uniq('cexp') }), 'card expense');
    },
    async income(accountId, amount = '10.00', date = today()) {
      return must(await c.post('/transactions/income', { accountId, categoryId: hh.incomeCat, amount, currency: 'EUR', date, description: uniq('inc') }), 'income').id;
    },
  };
  return hh;
}

/** n copies of the same request, fired together. */
export const burst = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
export const tally = (results) => results.reduce((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
export const ok = (r) => r.status >= 200 && r.status < 300;

export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
