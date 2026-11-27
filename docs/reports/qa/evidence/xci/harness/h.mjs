// Shared helpers for the XCI reproductions. Synthetic data only. No application logic imported.
import { execFileSync } from 'node:child_process';
import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';

// A harness failure must never look like "defect present" (exit 1): it exits 3.
for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, (e) => { console.error('HARNESS ERROR', e); process.exit(3); });

export function hardTimeout(ms = 90_000) {
  const t = setTimeout(() => { console.error('HARD TIMEOUT'); process.exit(3); }, ms);
  t.unref();
}
export function base() {
  const arg = process.argv[2];
  if (!arg) { console.error('usage: node <script> <apiBaseUrl e.g. http://127.0.0.1:3391/api/v1>'); process.exit(2); }
  const u = new URL(arg);
  if (u.hostname !== '127.0.0.1') { console.error('loopback only'); process.exit(2); }
  return u.origin;
}
export function must(r, ...ok) {
  const allowed = ok.length ? ok : [200, 201, 204];
  if (!allowed.includes(r.status)) throw new Error(`unexpected ${r.status}: ${r.text.slice(0, 400)}`);
  return r.json;
}
export async function setup(origin, label = 'xci') {
  const c = createClient(origin);
  const reg = await c.post('/auth/register', { email: `${label}-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'QA Sintético' });
  must(reg);
  const cats = must(await c.get('/categories/flat'));
  const expense = cats.find((x) => x.type === 'EXPENSE' && x.parentId);
  const income = cats.find((x) => x.type === 'INCOME' && x.parentId);
  return { c, expense: expense.id, income: income.id, me: reg.json };
}
export async function bankAccount(c, name, currency = 'EUR', opening = '5000.00') {
  return must(await c.post('/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency, openingBalance: opening, openingBalanceDate: '2026-01-01' })).id;
}
export const accountBalance = async (c, id) => must(await c.get('/accounts')).find((a) => a.id === id)?.balance;
export const MAP = { date: 'date', description: 'description', amount: 'amount', dateFormat: 'DMY', decimalSeparator: ',' };
export async function upload(c, accountId, content, mapping = MAP, filename = 'qa.csv') {
  return must(await c.post('/imports', { accountId, filename, content, mapping }));
}
export const confirm = (c, batchId, selections) => c.post(`/imports/${batchId}/confirm`, { selections });
export async function batchStatus(c, batchId) { return must(await c.get('/imports')).find((b) => b.id === batchId)?.status; }
export const brief = (records) => records.map((r) => ({ line: r.lineNumber, date: r.date, amount: r.amount, description: r.description, verdict: r.verdict, errors: r.errors }));
export const out = (label, value) => console.log(`${label}: ${JSON.stringify(value)}`);
// Read-only evidence (and, only where a header says so, test-state setup) in the throwaway database.
export function sql(query) {
  const container = process.env.XCI_PG_CONTAINER ?? 'home-erp-qa-xci-pg';
  const db = process.env.XCI_PG_DB ?? 'xci';
  if (!container.startsWith('home-erp-qa-xci')) throw new Error('only my own container');
  return execFileSync('docker', ['exec', container, 'psql', '-U', 'qa', '-d', db, '-At', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8', timeout: 20_000 }).trim();
}
export function finish(defect, summary) {
  console.log(`${defect ? 'DEFECT PRESENT' : 'defect absent'}: ${summary}`);
  process.exit(defect ? 1 : 0);
}
