// Session expiry (absolute + idle), revocation, and password-change/reset session
// rotation, verified by manipulating OWN throwaway DB timestamps (authorized dev data).
import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';
import { execFileSync } from 'node:child_process';
const base = process.argv[2] ?? 'http://127.0.0.1:3346';
const PG = process.env.QA_PG ?? 'home-erp-qa-security-pg';
const DB = process.env.QA_DB ?? 'sec_rl2';
const sql = (q) => execFileSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', DB, '-Atq', '-v', 'ON_ERROR_STOP=1'], { input: q }).toString().trim();
const must = (r, l) => { if (r.status >= 300) throw new Error(`${l}: ${r.status} ${r.text}`); return r.json; };

const email = `life-${Date.now()}@exemplo.local`;
const c = createClient(base);
must(await c.post('/auth/register', { email, password: PASSWORD, displayName: 'Life' }), 'register');
const sessionId = sql(`select s.id from sessions s join users u on u.id=s."userId" where u.email='${email}' order by s."createdAt" desc limit 1`);

console.log('--- baseline: session works ---', (await c.get('/auth/me')).status);

console.log('--- idle expiry: lastSeenAt pushed 8 days back (limit is 7) ---');
sql(`update sessions set "lastSeenAt" = now() - interval '8 days' where id='${sessionId}'`);
console.log((await c.get('/auth/me')).status, 'expect 401');

// fresh session to test absolute expiry independently
const c2 = createClient(base);
must(await c2.post('/auth/login', { email, password: PASSWORD }), 'login2');
const s2 = sql(`select id from sessions where "userId"=(select id from users where email='${email}') order by "createdAt" desc limit 1`);
console.log('--- absolute expiry: expiresAt pushed to the past (lastSeenAt left recent) ---');
sql(`update sessions set "expiresAt" = now() - interval '1 minute' where id='${s2}'`);
console.log((await c2.get('/auth/me')).status, 'expect 401');

// fresh session to test revocation
const c3 = createClient(base);
must(await c3.post('/auth/login', { email, password: PASSWORD }), 'login3');
console.log('--- revoked session (revokedAt set) must not be usable even though not expired ---');
sql(`update sessions set "revokedAt" = now() where id = (select id from sessions where "userId"=(select id from users where email='${email}') order by "createdAt" desc limit 1)`);
console.log((await c3.get('/auth/me')).status, 'expect 401');

// password change rotates THIS session's token and ends every OTHER session
console.log('--- password change: other sessions end, this one gets a new working token ---');
const cA = createClient(base);
await cA.post('/auth/login', { email, password: PASSWORD });
const cB = createClient(base);
await cB.post('/auth/login', { email, password: PASSWORD });
const changed = must(await cA.post('/auth/password', { currentPassword: PASSWORD, newPassword: PASSWORD + '-new' }), 'change');
console.log('A after change (should still work, rotated token):', (await cA.get('/auth/me')).status);
console.log('B (other session, should be ended):', (await cB.get('/auth/me')).status);

// password reset ends ALL sessions including the one that issued it indirectly
console.log('--- password reset via admin-issued link ends every session ---');
