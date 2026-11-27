// FIN-002: GET /reports/monthly expensesByPerson splits a transfer FEE using the transferred
// principal as if it were a mixed payment: wrong and even NEGATIVE expense per person.
// usage: node FIN-002.mjs <apiBase>
import { household, check, finish, S, D } from './_lib.mjs';
const { api, cat, account, person } = await household();
const p1 = await person('Pessoa Um'), p2 = await person('Pessoa Dois');
const a = await account('Conta Um', 'EUR', { holderPersonId: p1 }), b = await account('Conta Dois', 'EUR', { holderPersonId: p2 });
await api.ok('POST', '/transactions/transfer', { fromAccountId: a, toAccountId: b, amount: '500', currency: 'EUR', feeAmount: '5', feeCategoryId: cat('Impostos e taxas / Taxas bancárias'), date: '2026-03-10', description: 'transferencia com tarifa' });
const norm = (r) => r.expensesByPerson.map((x) => `${x.personId === p1 ? 'Um' : x.personId === p2 ? 'Dois' : 'partilhada'}=${S(D(x.total))}`).sort();
const all = await api.ok('GET', '/reports/monthly?month=2026-03-01');
check('household total expense is the fee', '5.000000', S(D(all.expenses)));
check('household report: fee belongs to the paying holder only (ADR-0024 D15)', ['Um=5.000000'], norm(all));
const only = await api.ok(`GET`, `/reports/monthly?month=2026-03-01&holderPersonId=${p1}`);
check('person view of the payer', ['Um=5.000000'], norm(only));
finish();
