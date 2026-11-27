// QA-001 closing: three security checks that no auditor executed.
//   A) an administrator-issued password reset ends every session of that person;
//   B) an expired invite is refused (control: a valid one works);
//   C) what the API answers to another origin (CORS headers and writes).
// usage: node closing-security.mjs <api base> <postgres container> <database> <repo>
// The database must be fresh and the coordinator's own throwaway one.
import { execFileSync } from 'node:child_process';
const [base, PG, DB, repo] = process.argv.slice(2);
const { createClient, PASSWORD } = await import(`${repo}/scripts/lib/client.mjs`);
if (!/^home-erp-qa-/.test(PG)) throw new Error('refusing: not an audit container');
const sql = (q) => execFileSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], { input: q }).toString().trim();
setTimeout(() => { console.error('TIMEOUT'); process.exit(3); }, 120_000).unref();
let failed = 0;
const check = (label, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} -> ${got}`); };
const must = (r, l) => { if (r.status >= 300) throw new Error(`${l}: ${r.status} ${r.text}`); return r.json; };

const admin = createClient(base);
must(await admin.post('/auth/register', { email: 'admin-closing@exemplo.local', password: PASSWORD, displayName: 'Admin', householdName: 'Casa QA' }), 'register admin');

console.log('--- B) expired invite');
const join = async (token, email) => createClient(base).post('/auth/register', { email, password: PASSWORD, displayName: 'Convidado', inviteToken: token });
const expired = must(await admin.post('/invites', { role: 'MEMBER', expiresInDays: 1 }), 'invite 1');
sql(`update household_invites set "expiresAt" = now() - interval '1 minute' where id = '${expired.id}'`);
const before = Number(sql('select count(*) from users'));
const preview = await createClient(base).post('/auth/invites/preview', { token: expired.token });
check('preview of an expired invite is refused', preview.status >= 400, preview.status);
const late = await join(expired.token, 'late@exemplo.local');
check('registering with an expired invite is refused', late.status >= 400, late.status);
check('no user was created', Number(sql('select count(*) from users')) === before, sql('select count(*) from users'));
const valid = must(await admin.post('/invites', { role: 'MEMBER', expiresInDays: 1 }), 'invite 2');
const joined = await join(valid.token, 'member@exemplo.local');
check('control: a valid invite works', joined.status === 201 || joined.status === 200, joined.status);

console.log('--- A) administrator-issued password reset');
const login = async (password) => { const c = createClient(base); const r = await c.post('/auth/login', { email: 'member@exemplo.local', password }); return { c, status: r.status }; };
const s1 = await login(PASSWORD); const s2 = await login(PASSWORD);
check('control: two sessions work before the reset', (await s1.c.get('/auth/me')).status === 200 && (await s2.c.get('/auth/me')).status === 200, 'both');
const members = must(await admin.get('/members'), 'members');
const list = Array.isArray(members) ? members : members.items;
const userId = sql(`select id from users where email = 'member@exemplo.local'`);
const target = list.find((m) => m.userId === userId || m.email === 'member@exemplo.local');
const issued = must(await admin.post(`/members/${target.membershipId}/password-reset`, {}), 'issue reset');
check('issuing the link alone ends nothing', (await s1.c.get('/auth/me')).status === 200, 'session 1 still works');
const next = `${PASSWORD}-reposta`;
const done = await createClient(base).post('/auth/password-reset', { token: issued.token, newPassword: next });
check('the link resets the password', done.status === 200, done.status);
for (const [name, s] of [['session 1', s1], ['session 2', s2]]) { const st = (await s.c.get('/auth/me')).status; check(`${name} is ended by the reset`, st === 401, st); }
const write = await s1.c.post('/accounts', { name: 'Nao deve existir', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' });
check('an ended session cannot write', write.status === 401, write.status);
check('control: the administrator session survives', (await admin.get('/auth/me')).status === 200, 'admin ok');
const oldPw = await login(PASSWORD); check('the old password is refused', oldPw.status === 401, oldPw.status);
const newPw = await login(next); check('the new password works', newPw.status === 200 || newPw.status === 201, newPw.status);
const reuse = await createClient(base).post('/auth/password-reset', { token: issued.token, newPassword: `${next}-2` });
check('the same link cannot be used twice', reuse.status >= 400, reuse.status);

console.log('--- C) another origin');
const hdrs = (r) => ({ status: r.status, acao: r.headers.get('access-control-allow-origin'), acac: r.headers.get('access-control-allow-credentials') });
for (const origin of ['https://evil.example', 'null', 'http://localhost:5173.evil.example', 'http://localhost:5173']) {
  const allowed = origin === 'http://localhost:5173';
  const get = hdrs(await admin.raw('GET', '/auth/me', undefined, { Origin: origin }));
  const pre = await fetch(`${base}/api/v1/accounts`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  const p = hdrs(pre);
  const readable = (h) => h.acao === origin || h.acao === '*';
  check(`GET with Origin ${origin}: ${allowed ? 'readable (declared origin)' : 'not readable by that origin'}`, readable(get) === allowed, JSON.stringify(get));
  check(`preflight from ${origin}: ${allowed ? 'allowed' : 'not allowed'}`, readable(p) === allowed, JSON.stringify(p));
  const before2 = Number(sql('select count(*) from financial_accounts'));
  const post = await admin.raw('POST', '/accounts', { name: `Origem ${origin.length}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }, { Origin: origin });
  const after2 = Number(sql('select count(*) from financial_accounts'));
  check(`write with Origin ${origin}: ${allowed ? 'accepted' : 'refused, nothing created'}`, allowed ? after2 === before2 + 1 : post.status === 403 && after2 === before2, `${post.status}, accounts ${before2}->${after2}`);
}
console.log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);
