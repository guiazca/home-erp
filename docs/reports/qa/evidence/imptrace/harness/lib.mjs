// QA-001 / imptrace harness. Zero dependencies. Never imports application parsing code.
import { execFileSync } from 'node:child_process';

export const BASE = process.env.TRC_BASE ?? process.argv[2] ?? 'http://127.0.0.1:3350';
const PG = 'home-erp-qa-imptrace-pg';
export const DBNAME = process.env.TRC_DB ?? 'trc';
const EMAIL = 'trc-owner@exemplo.local';
const PASSWORD = 'synthetic-passphrase-trc-001';

export function client() {
  let cookie = '';
  const raw = async (method, path, body) => {
    const res = await fetch(`${BASE}/api/v1${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    return { status: res.status, json, text };
  };
  return {
    raw,
    get: (p) => raw('GET', p),
    post: (p, b) => raw('POST', p, b ?? {}),
    patch: (p, b) => raw('PATCH', p, b ?? {}),
    del: (p, b) => raw('DELETE', p, b),
  };
}

export function must(res, what) {
  if (res.status >= 300) throw new Error(`${what}: ${res.status} ${res.text.slice(0, 400)}`);
  return res.json;
}

/** Logs in as the synthetic owner, registering it on an empty database. */
export async function session() {
  const c = client();
  let r = await c.post('/auth/login', { email: EMAIL, password: PASSWORD });
  if (r.status >= 300) {
    r = await c.post('/auth/register', { email: EMAIL, password: PASSWORD, displayName: 'Pessoa Sintetica', householdName: 'Casa TRC', baseCurrency: 'EUR' });
    must(r, 'register');
  }
  c.householdId = must(await c.get('/auth/me'), 'me').household.id;
  return c;
}

let serial = 0;
export const tag = () => `${Date.now().toString(36)}${(++serial).toString(36)}`;

export async function categories(c) {
  const mk = async (type) => {
    const parent = must(await c.post('/categories', { name: `TRC ${type} ${tag()}`, type }), 'cat parent');
    const leaf = must(await c.post('/categories', { name: `Folha ${tag()}`, type, parentId: parent.id }), 'cat leaf');
    return leaf.id;
  };
  return { expense: await mk('EXPENSE'), income: await mk('INCOME') };
}

export async function bank(c, currency = 'EUR', opening = '1000.00') {
  return must(await c.post('/accounts', { name: `Conta ${tag()}`, kind: 'ASSET', type: 'CHECKING', currency, openingBalance: opening }), 'account').id;
}

export async function creditCard(c, currency = 'EUR') {
  const r = must(await c.post('/cards', { name: `Cartao ${tag()}`, currency, closingDay: 25, dueDay: 10 }), 'card');
  const list = must(await c.get('/cards'), 'cards');
  return list.find((x) => x.id === r.id);
}

export async function mealCard(c, currency = 'EUR') {
  return must(await c.post('/benefit-cards', { name: `Refeicao ${tag()}`, currency, openingBalance: '500.00', openingBalanceDate: '2026-01-01' }), 'meal').id;
}

export const MAP = { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' };

export async function upload(c, accountId, content, mapping = MAP, filename = 'synthetic.csv') {
  return c.post('/imports', { accountId, filename, content, mapping });
}
export const confirm = (c, batchId, selections) => c.post(`/imports/${batchId}/confirm`, { selections });
export const select = (records, cats) => records.map((r) => ({ recordId: r.id, categoryId: String(r.amount ?? '').startsWith('-') ? cats.expense : cats.income }));

/** Read-only query returning an array of row objects. */
export function db(sql) {
  const out = execFileSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', DBNAME, '-At', '-v', 'ON_ERROR_STOP=1'], {
    input: `select coalesce(json_agg(q), '[]'::json) from (${sql}) q;\n`, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out);
}

/** The fate of every stored record of a batch, as only the database can tell it. */
export function fates(batchId) {
  return db(`select r.id, r."lineNumber" line, r."isImported" imported, r."rawData" raw, r."parsedDate"::text as date,
      r."parsedAmount"::text amount, r."parsedCurrency" currency, r."parsedDescription" description,
      t.id "ownTx", t.status::text "ownStatus", l."transactionId" "linkTx", lt.status::text "linkStatus"
    from imported_records r
    left join transactions t on t."importedRecordId" = r.id
    left join imported_record_links l on l."importedRecordId" = r.id
    left join transactions lt on lt.id = l."transactionId"
    where r."batchId" = '${batchId}' order by r."lineNumber"`);
}

export function postingsOf(accountId) {
  return db(`select t.id tx, t.kind::text kind, t.status::text status, t.date::text as date, t.description, t.provenance::text provenance,
      t."importedRecordId" record, p.amount::text amount, p.currency,
      (select c."categoryId" from postings c where c."transactionId"=t.id and c."categoryId" is not null limit 1) category
    from postings p join transactions t on t.id=p."transactionId" where p."accountId"='${accountId}' order by t.date, t.description`);
}

export const batchRow = (batchId) => db(`select status::text status, "totalRecords" total, "duplicateRecords" dup, "importedRecords" imported, "confirmedAt"::text "confirmedAt", "errorMessage" error from import_batches where id='${batchId}'`)[0];

// ---------------------------------------------------------------------------
// Independent oracle: exact money and physical line inventory.
// ---------------------------------------------------------------------------
export function micro(value) {
  const m = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(String(value));
  if (!m) throw new Error(`oracle cannot read amount ${value}`);
  const v = BigInt(m[2]) * 1000000n + BigInt((m[3] ?? '').padEnd(6, '0') || '0');
  return m[1] ? -v : v;
}
export const fmtMicro = (v) => `${v < 0n ? '-' : ''}${(v < 0n ? -v : v) / 1000000n}.${String((v < 0n ? -v : v) % 1000000n).padStart(6, '0')}`;
export const sum = (list) => list.reduce((a, b) => a + b, 0n);

/** Physical lines: CRLF, LF or CR each end one line; a final unterminated line counts. */
export function physicalLines(text) {
  const t = text.replace(/^﻿/, '');
  const parts = t.split(/\r\n|\n|\r/);
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  return parts.map((raw, i) => ({ n: i + 1, raw }));
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const out = (name, value) => console.log(`${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
