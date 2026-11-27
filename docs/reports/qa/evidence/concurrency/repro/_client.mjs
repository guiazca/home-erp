// Shared by the reproductions: cookie-jar HTTP client + a fresh synthetic household. HTTP only, loopback only.
export const BASE = process.argv[2] ?? 'http://127.0.0.1:3348';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) { console.error('only http://127.0.0.1:<port>'); process.exit(2); }
const PASSWORD = 'palavra-passe-sintetica-qa-123';
export function client() {
  let cookie = '';
  const raw = async (method, path, body) => {
    const t = Date.now();
    const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.getSetCookie?.() ?? []; if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* empty */ }
    return { status: res.status, json, text, ms: Date.now() - t };
  };
  return { get: (p) => raw('GET', p), post: (p, b = {}) => raw('POST', p, b), patch: (p, b) => raw('PATCH', p, b), del: (p, b) => raw('DELETE', p, b) };
}
export function must(r, label) { if (r.status >= 300) { console.error(`SETUP ${label}: ${r.status} ${r.text.slice(0, 300)}`); process.exit(2); } return r.json; }
let n = 0; export const uniq = (p) => `${p}-${process.pid}-${Date.now().toString(36)}-${++n}`;
export async function household() {
  const c = client(); const email = `${uniq('repro')}@exemplo.local`;
  must(await c.post('/auth/register', { email, password: PASSWORD, displayName: 'Pessoa Sintetica' }), 'register (needs open registration)');
  must(await c.post('/auth/login', { email, password: PASSWORD }), 'login');
  const cats = must(await c.get('/categories/flat'), 'categories');
  const account = async () => must(await c.post('/accounts', { name: uniq('conta'), kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '10000' }), 'account').id;
  return { c, expenseCat: cats.find((x) => x.type === 'EXPENSE').id, incomeCat: cats.find((x) => x.type === 'INCOME').id, account };
}
export function verdict(present, detail) { console.log(`${present ? 'DEFECT PRESENT' : 'defect absent'}: ${detail}`); process.exit(present ? 1 : 0); }
