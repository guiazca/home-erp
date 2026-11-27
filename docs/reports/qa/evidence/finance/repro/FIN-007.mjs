// FIN-007: invalid input produces HTTP 500 instead of 400.
// usage: node FIN-007.mjs <apiBase>
import { household, check, finish } from './_lib.mjs';
const { api, cat, account } = await household();
const acc = await account('Conta'), br = await account('BR', 'BRL');
const E = cat('Outros / Diversos');
const card = (await api.ok('POST', '/cards', { name: 'K', currency: 'EUR', closingDay: 20, dueDay: 1 })).id;
const prov = (await api.ok('POST', '/providers', { name: 'P' })).id;
const exp = (date) => ({ accountId: acc, categoryId: E, amount: '1', currency: 'EUR', date, description: 'x' });
const plan = (extra) => ({ cardId: card, categoryId: E, totalAmount: '10', installmentCount: 2, currency: 'EUR', purchaseDate: '2025-03-10', description: 'p', ...extra });
const cases = [
  ['expense date 20250101', 'POST', '/transactions/expense', exp('20250101')],
  ['expense date 2025-W05', 'POST', '/transactions/expense', exp('2025-W05')],
  ['monthly report month=2025-W05', 'GET', '/reports/monthly?month=2025-W05'],
  ['dashboard month=20250101', 'GET', '/dashboard/summary?month=20250101'],
  ['budget status month=2025-W05', 'GET', '/budgets/status?month=2025-W05'],
  ['CSV export from=20250101', 'GET', '/reports/export/transactions?from=20250101&to=2025-12-31'],
  ['budget limit month=2025-W05', 'PUT', '/budgets/limits', { month: '2025-W05', categoryId: E, currency: 'EUR', plannedAmount: '5' }],
  ['bill periodStart 2025-W05', 'POST', '/bills', { providerId: prov, periodStart: '2025-W05', periodEnd: '2025-W06', issueDate: '2025-02-01', dueDate: '2025-02-20', totalAmount: '10', currency: 'EUR' }],
  ['installment total 0', 'POST', '/transactions/installment-purchase', plan({ totalAmount: '0' })],
  ['installment 0.01 in 2', 'POST', '/transactions/installment-purchase', plan({ totalAmount: '0.01' })],
  ['installment financedAmount 0', 'POST', '/transactions/installment-purchase', plan({ financedAmount: '0' })],
  ['transfer exchangeRate "0"', 'POST', '/transactions/transfer', { fromAccountId: acc, toAccountId: br, amount: '10', currency: 'EUR', receivedAmount: '60', receivedCurrency: 'BRL', exchangeRate: '0', date: '2025-03-10', description: 't' }],
];
for (const [label, method, path, body] of cases) {
  const r = await api.raw(method, path, body);
  check(`${label} -> 4xx`, true, r.status >= 400 && r.status < 500);
  console.log(`         status ${r.status}`);
}
// numeric(20,6) overflow of a materialised statement total: two individually valid amounts
const max = { cardId: card, categoryId: E, amount: '99999999999999.999999', currency: 'EUR', date: '2024-03-05', description: 'max' };
await api.ok('POST', '/transactions/expense', max);
const second = await api.raw('POST', '/transactions/expense', max);
check('second maximal purchase on one statement -> 4xx', true, second.status >= 400 && second.status < 500);
console.log(`         status ${second.status}`);
finish();
