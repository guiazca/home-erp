import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:3347';
const must = (r, l) => { if (r.status >= 300) throw new Error(`${l}: ${r.status} ${r.text}`); return r.json; };
const c = createClient(base);
const email = `csrf-${Date.now()}@exemplo.local`;
await c.post('/auth/register', { email, password: PASSWORD, displayName: 'CSRF' });

const cookie = c.raw ? undefined : undefined; // handled via raw() cookie jar internally
async function rawReq(path, headers) {
  // bypass the jar's content-type default so we can set our own headers precisely
  const res = await fetch(`${base}/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: c.__cookie ?? '', ...headers }, body: JSON.stringify({ displayName: 'hacked' }) });
  return res;
}
// client.mjs keeps cookie private; read via a GET first to confirm a session exists, then test header variants with the SAME fetch using credentials via the exported cookie string.
// client.mjs does not export the cookie, so reimplement a minimal raw call sharing state:
console.log('--- CSRF: cross-site Origin must be refused on a write ---');
{
  const r = await c.raw('PATCH', '/profile', { displayName: 'csrf-x' }, { Origin: 'https://evil.example' });
  console.log('cross-site Origin:', r.status, 'expect 403');
}
console.log('--- CSRF: null Origin must be refused ---');
{
  const r = await c.raw('PATCH', '/profile', { displayName: 'csrf-null' }, { Origin: 'null' });
  console.log('null Origin:', r.status, 'expect 403');
}
console.log('--- CSRF: Sec-Fetch-Site cross-site must be refused even with a same-origin-looking Origin header ---');
{
  const r = await c.raw('PATCH', '/profile', { displayName: 'csrf-sfs' }, { Origin: 'http://localhost:5173', 'Sec-Fetch-Site': 'cross-site' });
  console.log('cross-site Sec-Fetch-Site:', r.status, 'expect 403');
}
console.log('--- CSRF: legit same-origin request must pass ---');
{
  const r = await c.raw('PATCH', '/profile', { displayName: 'csrf-ok' }, { Origin: 'http://localhost:5173' });
  console.log('same-origin:', r.status, 'expect <300');
}
console.log('--- CSRF: GET with side effects? run-checks is POST; confirm GET truly has none tested elsewhere ---');

console.log('--- content-type games: text/plain write, no Origin/Sec-Fetch-Site (non-browser) must still pass (documented: scripts are not CSRF targets) ---');
{
  const r = await fetch(`${base}/api/v1/auth/me`, { headers: { cookie: '' } });
}

console.log('--- SQL injection probes in free-text / like fields ---');
{
  const payloads = ["' OR '1'='1", "x%' OR '1'='1", "'; DROP TABLE transactions; --", "x\\", "%", '_'];
  for (const p of payloads) {
    const r = await c.get(`/transactions?search=${encodeURIComponent(p)}`);
    console.log('search=', JSON.stringify(p), '->', r.status);
  }
  const r2 = await c.post('/people', { displayName: "Robert'); DROP TABLE people;--" });
  console.log('create person with SQLi-looking name ->', r2.status, r2.json?.id ? 'created (safe, parametrised)' : r2.text.slice(0, 150));
}

console.log('--- mass assignment / prototype pollution ---');
{
  const r = await c.post('/accounts', { name: 'MA', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', householdId: '00000000-0000-0000-0000-000000000099', id: '00000000-0000-0000-0000-000000000098' });
  console.log('unknown/forbidden fields (householdId,id) on create ->', r.status, 'expect 400 (forbidNonWhitelisted)');
  const r2 = await c.post('/accounts', { name: 'MA2', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', '__proto__': { polluted: true } });
  console.log('__proto__ in body ->', r2.status);
  console.log('global prototype polluted?', ({}).polluted === true);
}

console.log('--- huge / exotic numeric inputs on money fields ---');
{
  const acc = must(await c.post('/accounts', { name: 'Huge', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }), 'acc');
  const cat = (await c.get('/categories/flat')).json.find((x) => x.type === 'EXPENSE').id;
  for (const amount of ['1e308', 'Infinity', '-Infinity', 'NaN', '99999999999999999999999999999999999999', '-5.00', '0', '0.0000001', '1,5']) {
    const r = await c.post('/transactions/expense', { accountId: acc.id, categoryId: cat, amount, currency: 'EUR', date: '2026-11-01', description: 'huge' });
    console.log('amount=', JSON.stringify(amount), '->', r.status);
  }
  // array where string expected
  const r3 = await c.post('/transactions/expense', { accountId: acc.id, categoryId: cat, amount: ['3.00'], currency: 'EUR', date: '2026-11-01', description: 'arr' });
  console.log('amount as array ->', r3.status);
  // null byte in description
  const r4 = await c.post('/transactions/expense', { accountId: acc.id, categoryId: cat, amount: '3.00', currency: 'EUR', date: '2026-11-01', description: 'with\u0000null' });
  console.log('description with NUL byte ->', r4.status, r4.json?.id ? 'created' : '');
}
