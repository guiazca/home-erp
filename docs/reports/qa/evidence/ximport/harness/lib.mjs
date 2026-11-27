// Cross-review harness (ximport). Synthetic data only, loopback only.
import { execFileSync } from 'node:child_process';
export const BASE = process.env.BASE ?? process.argv[2] ?? 'http://127.0.0.1:3349';
export const DB = process.env.XDB ?? 'ximp';
export const PASSWORD = 'palavra-passe-de-teste-123';
let n = 0;
export function client(base = BASE) {
  let cookie = '';
  async function raw(method, path, body) {
    const res = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch {}
    return { status: res.status, json, text };
  }
  return { raw, get: (p) => raw('GET', p), post: (p, b) => raw('POST', p, b ?? {}), del: (p, b) => raw('DELETE', p, b), patch: (p, b) => raw('PATCH', p, b ?? {}) };
}
export function must(r, status = [200, 201]) {
  if (!status.includes(r.status)) throw new Error(`HTTP ${r.status}: ${r.text.slice(0, 600)}`);
  return r.json;
}
/** New user (own household) with accounts and categories. */
export async function world(tag = 'x', { currency = 'EUR' } = {}) {
  const c = client();
  const email = `${tag}-${Date.now()}-${++n}-${Math.floor(Math.random() * 1e6)}@exemplo.local`;
  must(await c.post('/auth/register', { email, password: PASSWORD, displayName: `QA ${tag}`, baseCurrency: currency }));
  const w = { c, email };
  w.account = async (name, type = 'CHECKING', cur = currency, kind = 'ASSET') =>
    must(await c.post('/accounts', { name, kind, type, currency: cur })).id;
  w.bank = await w.account('Banco Ficticio');
  let cats = must(await c.get('/categories/flat'));
  if (!cats.some((x) => x.type === 'EXPENSE' && x.parentId)) {
    for (const [type, name] of [['EXPENSE', 'Despesas QA'], ['INCOME', 'Receitas QA']]) {
      const root = must(await c.post('/categories', { name, type }));
      must(await c.post('/categories', { name: `${name} filha`, type, parentId: root.id }));
    }
    cats = must(await c.get('/categories/flat'));
  }
  w.cats = cats;
  w.exp = cats.find((x) => x.type === 'EXPENSE' && x.parentId).id;
  w.inc = cats.find((x) => x.type === 'INCOME' && x.parentId).id;
  w.expPath = cats.find((x) => x.id === w.exp).path;
  w.incPath = cats.find((x) => x.id === w.inc).path;
  w.card = async (name = 'Cartao QA', cur = currency, closingDay = 25, dueDay = 5) => {
    const r = must(await c.post('/cards', { name, currency: cur, closingDay, dueDay }));
    const list = must(await c.get('/cards'));
    return list.find((x) => x.id === r.id);
  };
  w.rule = async (pattern, categoryId = w.exp) => must(await c.post('/categorization/rules', { pattern, categoryId, matchType: 'CONTAINS' }));
  w.upload = (content, accountId = w.bank, mapping = MAP, filename = 'qa.csv') =>
    c.post('/imports', { accountId, filename, content, mapping });
  w.preview = async (content, accountId, mapping, filename) => must(await w.upload(content, accountId, mapping, filename));
  w.confirm = (batchId, selections) => c.post(`/imports/${batchId}/confirm`, { selections });
  return w;
}
export const MAP = { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'ISO', decimalSeparator: '.' };
export const csv = (rows, header = 'Date;Description;Amount') => [header, ...rows].join('\n') + '\n';
/** Independent oracle: straight SQL, numeric arithmetic in the database. */
export function sql(q, db = DB) {
  const out = execFileSync('docker', ['exec', '-i', 'home-erp-qa-ximport-pg', 'psql', '-U', 'qa', '-d', db, '-AtF', '|', '-v', 'ON_ERROR_STOP=1'], { input: q }).toString().trim();
  return out ? out.split('\n').map((l) => l.split('|')) : [];
}
const uuid = (s) => { if (!/^[0-9a-f-]{36}$/.test(s)) throw new Error('bad uuid'); return `'${s}'`; };
/** Active (not cancelled) movements touching an account: [kind, date, amount, description]. */
export const ledger = (accountId) => sql(
  `select t.kind, to_char(t.date,'YYYY-MM-DD'), p.amount::numeric(20,2), t.description from postings p join transactions t on t.id=p."transactionId" where p."accountId"=${uuid(accountId)} and t.status<>'CANCELLED' order by 2,4,1,3`);
export const balance = (accountId) => sql(
  `select coalesce(sum(p.amount),0)::numeric(20,2), count(*) from postings p join transactions t on t.id=p."transactionId" where p."accountId"=${uuid(accountId)} and t.status<>'CANCELLED'`)[0];
export const batchRow = (id) => sql(`select status, "totalRecords", "duplicateRecords", "importedRecords", ("confirmedAt" is not null) from import_batches where id=${uuid(id)}`)[0];
export const short = (recs) => recs.map((r) => ({ line: r.lineNumber, date: r.date, amount: r.amount, desc: r.description, verdict: r.verdict, errors: r.errors?.length ?? 0 }));
export const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
