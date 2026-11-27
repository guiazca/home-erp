// SEC-002: a NUL byte (U+0000) in a free-text field (e.g. transaction description)
// is accepted by class-validator (@IsString/@Length do not forbid it) and reaches
// PostgreSQL, which rejects it with "invalid byte sequence for encoding UTF8:
// 0x00". That Prisma error is not one of the codes ProblemDetailsFilter maps
// (P2002/P2025/P2003), so it falls through to the generic 500 branch.
//   - In development (NODE_ENV!=production) the response "detail" field leaks the
//     absolute server file path, a source snippet and the raw Postgres error text.
//   - In production the message is correctly redacted to "Ocorreu um erro
//     inesperado." (invariant I7 holds); the crash itself (functional defect) remains.
// usage: node SEC-002.mjs <api-base-url>   (fresh empty database)
//   exit 1 = defect present (500 on first write attempt), 0 = absent (400 or success).
import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:3341';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('loopback only');
const must = (r, l) => { if (r.status >= 300) throw new Error(`${l}: ${r.status} ${r.text}`); return r.json; };

const c = createClient(base);
await c.post('/auth/register', { email: `sec002-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'SEC-002' });
const acc = must(await c.post('/accounts', { name: 'SEC-002', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }), 'account');
const cat = (await c.get('/categories/flat')).json.find((x) => x.type === 'EXPENSE').id;

const r = await c.post('/transactions/expense', {
  accountId: acc.id,
  categoryId: cat,
  amount: '3.00',
  currency: 'EUR',
  date: '2026-11-01',
  description: 'with\u0000null',
});

console.log(JSON.stringify({ status: r.status, bodySnippet: r.text.slice(0, 200) }));
if (r.status === 500) {
  console.log('DEFECT PRESENT: a NUL byte in a free-text field crashes the request with an unhandled 500.');
  process.exit(1);
}
console.log('defect not reproduced (the input was validated/refused cleanly, or accepted without crashing)');
process.exit(0);
