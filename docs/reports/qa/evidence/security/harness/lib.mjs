// Shared helpers for the SEC audit harness. Synthetic data only, loopback only.
import { execFileSync } from 'node:child_process';
import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';

export { PASSWORD };
export const BASE = process.argv[2]?.startsWith('http') ? process.argv[2] : (process.env.QA_BASE ?? 'http://127.0.0.1:3341');
export const PG = process.env.QA_PG ?? 'home-erp-qa-security-pg';
export const DB = process.env.QA_DB ?? 'sec';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw new Error('loopback only');

export const client = () => createClient(BASE);
export const sql = (q) =>
  execFileSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], { input: q, maxBuffer: 64e6 }).toString().trim();

let tables;
/** Hash of every row of every table (sessions without lastSeenAt): proves nothing was written. */
export function snapshot() {
  tables ??= sql(`select table_name from information_schema.tables where table_schema='public' and table_name <> '_prisma_migrations' order by 1`).split('\n');
  const q = tables
    .map((t) => {
      const row = t === 'sessions' ? `(to_jsonb(x) - 'lastSeenAt')::text` : 'x::text';
      return `select '${t}' t, md5(coalesce(string_agg(${row}, '|' order by ${row}),'')) h from "${t}" x`;
    })
    .join(' union all ');
  return Object.fromEntries(sql(q).split('\n').map((l) => l.split('|')));
}
export const diffSnapshot = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k]);

let seq = 0;
export const uniq = (p = 'x') => `${p}-${Date.now().toString(36)}-${++seq}`;
export const email = (p) => `${uniq(p)}@exemplo.local`;

export function must(res, label) {
  if (res.status >= 300) throw new Error(`${label}: HTTP ${res.status} ${res.text.slice(0, 300)}`);
  return res.json;
}

export async function register(c, p, extra = {}) {
  const mail = email(p);
  const me = must(await c.post('/auth/register', { email: mail, password: PASSWORD, displayName: uniq(p), ...extra }), `register ${p}`);
  return { c, email: mail, me, userId: me.user.id, householdId: me.household.id };
}

export async function invite(admin, role = 'MEMBER', extra = {}) {
  return must(await admin.c.post('/invites', { role, ...extra }), 'invite').token;
}

export async function invited(admin, p, role = 'MEMBER') {
  const token = await invite(admin, role);
  const u = await register(client(), p, { inviteToken: token });
  const members = must(await admin.c.get('/members'), 'members');
  u.membershipId = members.find((m) => m.email === u.email).membershipId;
  return u;
}
