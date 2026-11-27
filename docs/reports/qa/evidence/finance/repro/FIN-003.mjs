// FIN-003: simple CSV/JSON export drops the destination of a transfer between two accounts
// that have the same name (e.g. "Poupança" in two banks).
// usage: node FIN-003.mjs <apiBase>
import { household, check, finish } from './_lib.mjs';
const { api, account } = await household();
const a = await account('Poupança', 'EUR', { institutionName: 'Banco Ficticio Um' });
const b = await account('Poupança', 'EUR', { institutionName: 'Banco Ficticio Dois' });
await api.ok('POST', '/transactions/transfer', { fromAccountId: a, toAccountId: b, amount: '250', currency: 'EUR', date: '2026-03-10', description: 'entre poupancas' });
const j = await api.ok('GET', '/reports/export/transactions.json?from=2026-03-01&to=2026-03-31&mode=simple');
const r = j.rows[0];
console.log((await api.raw('GET', '/reports/export/transactions?from=2026-03-01&to=2026-03-31&mode=simple')).text);
check('destination columns of the transfer', { to_account: 'Poupança', to_amount: '250', to_currency: 'EUR' }, { to_account: r.to_account, to_amount: r.to_amount, to_currency: r.to_currency });
finish();
