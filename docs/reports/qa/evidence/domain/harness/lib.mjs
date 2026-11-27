// Shared harness (QA-001, domain). No application business logic is imported.
import { execFileSync } from 'node:child_process';
import { writeFileSync, appendFileSync, readFileSync } from 'node:fs';
export const A = '$SP/agents/domain';
const { createClient } = await import('<repo>/scripts/lib/client.mjs');
export const BASE = process.env.BASE ?? 'http://127.0.0.1:3347';
export const PORT = new URL(BASE).port;
export const DB = process.env.DB ?? 'dom_main';
export const PW = 'palavra-passe-sintetica-qa-123';

// ---- exact money (BigInt micro units) ----
export const M = (s) => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s).trim());
  if (!m) throw new Error('bad money ' + s);
  const f = (m[3] ?? '').padEnd(6, '0');
  if (f.length > 6 && /[1-9]/.test(f.slice(6))) throw new Error('too many decimals ' + s);
  const v = BigInt(m[2]) * 1000000n + BigInt(f.slice(0, 6));
  return m[1] ? -v : v;
};
export const S = (v) => `${v < 0n ? '-' : ''}${(v < 0n ? -v : v) / 1000000n}.${String((v < 0n ? -v : v) % 1000000n).padStart(6, '0')}`;
export const cents = (c) => S(BigInt(c) * 10000n);
export const sum = (list) => list.reduce((a, b) => a + b, 0n);
export const max0 = (v) => (v > 0n ? v : 0n);
export const bmin = (a, b) => (a < b ? a : b);

// ---- deterministic RNG (mulberry32) ----
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return { next, int, pick: (l) => l[int(0, l.length - 1)], shuffle: (l) => { const c = [...l]; for (let i = c.length - 1; i > 0; i--) { const j = int(0, i); [c[i], c[j]] = [c[j], c[i]]; } return c; } };
}

// ---- civil dates (own implementation) ----
export const dim = (y, m) => [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
export const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const ymAdd = (y, m, n) => { const t = y * 12 + (m - 1) + n; return [Math.floor(t / 12), (t % 12) + 1]; };
export const dayIn = (y, m, d) => iso(y, m, Math.min(d, dim(y, m)));
/** ADR / doc 08: purchase up to the closing day (inclusive) enters the statement closing that month. */
export function oracleCycle(date, closingDay, dueDay) {
  let [y, m] = date.split('-').map(Number);
  if (date > dayIn(y, m, closingDay)) [y, m] = ymAdd(y, m, 1);
  return oracleCycleOfMonth(y, m, closingDay, dueDay);
}
export function oracleCycleOfMonth(y, m, closingDay, dueDay) {
  const closing = dayIn(y, m, closingDay);
  let [dy, dmo] = [y, m];
  if (!(dueDay > closingDay)) [dy, dmo] = ymAdd(y, m, 1);
  return { closing, due: dayIn(dy, dmo, dueDay), y, m };
}

// ---- database ground truth ----
export function sql(query, db = DB) {
  const out = execFileSync('docker', ['exec', '-i', 'home-erp-qa-domain-pg', 'psql', '-U', 'qa', '-d', db, '-At', '-F', '\u001f', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' });
  return out.split('\n').filter(Boolean).map((l) => l.split('\u001f'));
}

// ---- controlled clock of the API process ----
export function setClock(isoInstant) { writeFileSync(`${A}/clock-${PORT}.txt`, isoInstant ?? ''); }

// ---- results ----
export function recorder(name) {
  const rows = [];
  const file = `${A}/evidence/${name}.txt`;
  writeFileSync(file, `# ${name} ${new Date().toISOString()}\n`);
  const log = (line) => { appendFileSync(file, line + '\n'); console.log(line); };
  let pass = 0, fail = 0;
  return {
    log,
    section: (s) => log(`\n== ${s}`),
    check(label, expected, actual, quiet = false) {
      const ok = JSON.stringify(expected) === JSON.stringify(actual);
      if (ok) { pass++; if (!quiet) log(`  ok   ${label} => ${JSON.stringify(actual)}`); }
      else { fail++; rows.push(label); log(`  FAIL ${label}\n       expected ${JSON.stringify(expected)}\n       actual   ${JSON.stringify(actual)}`); }
      return ok;
    },
    done() { log(`\n${pass} passed, ${fail} failed`); return { pass, fail, rows }; },
  };
}

// ---- API helpers ----
let counter = 0;
export async function household(opts = {}) {
  const api = createClient(opts.base ?? BASE);
  const email = `dom-${Date.now()}-${process.pid}-${++counter}@exemplo.local`;
  sql(`update instance_settings set "registrationOpen"=true where id=1`, opts.db ?? DB);
  let r = await api.post('/auth/register', { email, password: PW, displayName: 'Pessoa Sintetica', baseCurrency: opts.currency ?? 'EUR', ...(opts.invite ? { inviteToken: opts.invite } : {}) });
  if (r.status !== 201) throw new Error(`register ${r.status} ${r.text}`);
  const hid = r.json.household.id;
  const alignSession = () => {
    // Prisma fills lastSeenAt with the REAL clock; align it with the controlled one or the idle timeout fires.
    const port = new URL(opts.base ?? BASE).port;
    let clock = ''; try { clock = readFileSync(`${A}/clock-${port}.txt`, 'utf8').trim(); } catch {}
    if (clock) sql(`update sessions set "lastSeenAt"='${clock}' where "userId"=(select id from users where email='${email}') and "revokedAt" is null`, opts.db ?? DB);
  };
  alignSession();
  if (opts.timezone) sql(`update households set timezone='${opts.timezone}' where id='${hid}'`, opts.db ?? DB);
  const cats = (await api.get('/categories/flat')).json;
  const cat = (type, i = 0) => cats.filter((c) => c.type === type)[i].id;
  const ok = async (method, path, body, status) => {
    const res = await api.raw(method, path, body);
    if (status ? res.status !== status : res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${res.text.slice(0, 400)}\n${JSON.stringify(body)}`);
    return res.json;
  };
  return {
    api, email, hid, cats, cat, expCat: cat('EXPENSE', 0), expCat2: cat('EXPENSE', 1), incCat: cat('INCOME', 0),
    ok, post: (p, b) => ok('POST', p, b), get: (p) => ok('GET', p), patch: (p, b) => ok('PATCH', p, b),
    relogin: async () => {
      api.clear(); const res = await api.post('/auth/login', { email, password: PW }); if (res.status !== 200) throw new Error('login ' + res.status + res.text);
      alignSession();
    },
    account: async (name, extra = {}) => (await ok('POST', '/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '10000', openingBalanceDate: '2020-01-01', ...extra })).id,
    card: async (name, closingDay, dueDay, extra = {}) => {
      const c = await ok('POST', '/cards', { name, currency: 'EUR', closingDay, dueDay, ...extra });
      return { id: c.id, accountId: c.accountId, closingDay, dueDay, name, currency: extra.currency ?? 'EUR' };
    },
  };
}

/**
 * Independent statement oracle. Ledger truth comes from SQL (card account lines per
 * statement), the carried credit from the ADR-0021 formula, written here with BigInt.
 * Returns a list of discrepancies (empty = invariants hold).
 */
export async function cardInvariants(h, card, { allowUnassigned = false } = {}) {
  const problems = [];
  const rows = sql(`select s.id, s."closingDate", s."dueDate",
      coalesce(sum(-p.amount) filter (where t.kind<>'CARD_PAYMENT' and t.status<>'CANCELLED'),0),
      coalesce(sum(p.amount) filter (where t.kind='CARD_PAYMENT' and t.status<>'CANCELLED'),0),
      s."totalAmount", s."paidAmount", s."creditBroughtForward", s."creditApplied", s.status
    from card_statements s join cards c on c.id=s."cardId"
    left join transactions t on t."cardStatementId"=s.id
    left join postings p on p."transactionId"=t.id and p."accountId"=c."accountId"
    where s."cardId"='${card.id}' group by s.id order by s."closingDate"`);
  const api = (await h.get(`/cards/${card.id}/statements`)).slice().reverse();
  if (api.length !== rows.length) problems.push(`statement count api=${api.length} db=${rows.length}`);
  let carry = 0n, sumOpen = 0n, sumNet = 0n;
  rows.forEach((r, i) => {
    const total = M(r[3]), paid = M(r[4]);
    const left = total - paid;
    const applied = bmin(carry, max0(left));
    const open = max0(left) - applied;
    const next = carry - applied + max0(-left);
    const a = api[i];
    const expect = { closingDate: r[1], totalAmount: S(total), paidAmount: S(paid), creditBroughtForward: S(carry), creditApplied: S(applied), creditCarriedForward: S(next), outstanding: S(open) };
    for (const [k, v] of Object.entries(expect)) if (a?.[k] !== v) problems.push(`${r[1]} ${k}: expected ${v} got ${a?.[k]}`);
    // stored columns must equal the ledger
    if (M(r[5]) !== total || M(r[6]) !== paid || M(r[7]) !== carry || M(r[8]) !== applied) problems.push(`${r[1]} stored columns differ: ${r.slice(5, 9)}`);
    const wantPaid = open === 0n && (total > 0n || paid > 0n);
    if (wantPaid !== (r[9] === 'PAID')) problems.push(`${r[1]} status ${r[9]} but outstanding=${S(open)} total=${S(total)} paid=${S(paid)}`);
    if (r[9] === 'PARTIALLY_PAID' && !(open > 0n && paid + applied > 0n)) problems.push(`${r[1]} PARTIALLY_PAID inconsistent`);
    carry = next; sumOpen += open; sumNet += left;
  });
  const [[bal]] = sql(`select coalesce(sum(p.amount),0) from postings p join transactions t on t.id=p."transactionId" where p."accountId"='${card.accountId}' and p.currency='${card.currency}' and t.status<>'CANCELLED'`);
  const owed = -M(bal);
  if (!allowUnassigned) {
    if (owed !== sumNet) problems.push(`ledger debt ${S(owed)} != sum(total-paid) ${S(sumNet)}`);
    if (owed !== sumOpen - carry) problems.push(`ledger debt ${S(owed)} != sum(outstanding) ${S(sumOpen)} - final credit ${S(carry)}`);
  }
  const listed = (await h.get('/cards')).find((c) => c.id === card.id);
  if (listed) {
    if (listed.currentDebt !== S(max0(owed))) problems.push(`card list debt ${listed.currentDebt} != ledger ${S(max0(owed))}`);
    if (listed.creditBalance !== S(max0(-owed))) problems.push(`card list credit ${listed.creditBalance} != ${S(max0(-owed))}`);
  }
  // unbalanced ledger anywhere in this household?
  const bad = sql(`select t.id from transactions t join postings p on p."transactionId"=t.id where t."householdId"='${h.hid}' group by t.id, p.currency having sum(p.amount)<>0`);
  if (bad.length) problems.push(`unbalanced transactions: ${bad.length}`);
  return problems;
}
export const snapshot = async (h, card) => (await h.get(`/cards/${card.id}/statements`)).slice().reverse().map((s) => `${s.closingDate} due ${s.dueDate} total ${s.totalAmount} paid ${s.paidAmount} bf ${s.creditBroughtForward} applied ${s.creditApplied} cf ${s.creditCarriedForward} open ${s.outstanding} ${s.status}`);
