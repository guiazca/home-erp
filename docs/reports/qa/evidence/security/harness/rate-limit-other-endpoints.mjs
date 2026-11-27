// Verifies the SAME synchronous counting for the other password-checking
// endpoints the brief names: invite preview, password reset, password change,
// backup restore confirmation. Fresh DB expected. Usage: node ... <base>
import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:3341';
if (!new URL(base).hostname.match(/^127\.0\.0\.1$/)) throw new Error('loopback only');
const must = (r, l) => { if (r.status >= 300) throw new Error(`${l}: ${r.status} ${r.text}`); return r.json; };

const admin = createClient(base);
const me = must(await admin.post('/auth/register', { email: `rl-admin-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'RL Admin' }), 'register');

console.log('--- invite preview: 40 concurrent guesses, same address ---');
{
  const res = await Promise.all(Array.from({ length: 40 }, () => admin.raw('POST', '/auth/invites/preview', { token: 'x'.repeat(43) })));
  const evaluated = res.filter((r) => r.status !== 429).length;
  console.log(JSON.stringify({ sent: 40, evaluated, expectLE: 8 }));
}

console.log('--- password-reset: 40 concurrent guesses, same address ---');
{
  const res = await Promise.all(Array.from({ length: 40 }, () => admin.raw('POST', '/auth/password-reset', { token: 'y'.repeat(43), newPassword: PASSWORD })));
  const evaluated = res.filter((r) => r.status !== 429).length;
  console.log(JSON.stringify({ sent: 40, evaluated, expectLE: 8 }));
}

console.log('--- password change: 20 concurrent wrong currentPassword, same account+address ---');
{
  const c = createClient(base);
  must(await c.post('/auth/register', { email: `rl-victim-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'Victim' }), 'register2');
  const res = await Promise.all(Array.from({ length: 20 }, () => c.raw('POST', '/auth/password', { currentPassword: 'wrong-' + Math.random(), newPassword: PASSWORD + '2' })));
  const evaluated = res.filter((r) => r.status !== 429).length;
  console.log(JSON.stringify({ sent: 20, evaluated, expectLE: 8 }));
}

console.log('--- backup restore confirmPassword: 20 concurrent wrong passwords, same account+address ---');
{
  const res = await Promise.all(Array.from({ length: 20 }, () => admin.raw('POST', '/backup/backups/home-erp-20261101T000000Z/restore', { confirm: 'RESTAURAR home-erp-20261101T000000Z', password: 'wrong-' + Math.random() })));
  const evaluated = res.filter((r) => r.status !== 429).length;
  console.log(JSON.stringify({ sent: 20, evaluated, expectLE: 8, statuses: [...new Set(res.map((r) => r.status))] }));
}
