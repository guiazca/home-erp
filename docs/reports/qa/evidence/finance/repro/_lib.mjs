// Shared setup for the reproductions. Each repro registers its own synthetic household
// (works on a fresh empty database, or on any instance with registration open).
import { createClient, PASSWORD, D, S } from '../harness/lib/base.mjs';
export { D, S };

export async function household(base = process.argv[2] ?? 'http://127.0.0.1:3342', baseCurrency = 'EUR') {
  const api = createClient(base);
  const email = `qa-repro-${process.pid}-${Math.floor(Math.random() * 1e9)}@exemplo.local`;
  await api.ok('POST', '/auth/register', { email, password: PASSWORD, displayName: 'Repro Ficticio', baseCurrency });
  const flat = await api.ok('GET', '/categories/flat');
  const cat = (p) => { const c = flat.find((x) => x.path === p); if (!c) throw new Error(`category ${p}`); return c.id; };
  const account = async (name, currency = 'EUR', extra = {}) => (await api.ok('POST', '/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency, openingBalance: '1000', openingBalanceDate: '2020-01-01', ...extra })).id;
  const person = async (displayName) => (await api.ok('POST', '/people', { displayName })).id;
  return { api, cat, account, person };
}

const checks = [];
export function check(label, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  checks.push(ok);
  console.log(`${ok ? 'ok     ' : 'DEFECT '} ${label}\n         expected: ${JSON.stringify(expected)}\n         observed: ${JSON.stringify(actual)}`);
}
export function finish() {
  const present = checks.some((c) => !c);
  console.log(present ? '\nDefect PRESENT (exit 1)' : '\nDefect absent (exit 0)');
  process.exit(present ? 1 : 0);
}
