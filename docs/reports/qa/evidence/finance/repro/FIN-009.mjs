// FIN-009: contradictory or meaningless input is accepted (201/200); part of it is silently ignored.
// usage: node FIN-009.mjs <apiBase>
import { household, check, finish } from './_lib.mjs';
const { api, cat, account } = await household();
const a = await account('A'), b = await account('B');
const E = cat('Outros / Diversos');
const card = (await api.ok('POST', '/cards', { name: 'K', currency: 'EUR', closingDay: 20, dueDay: 1 })).id;
const tr = { fromAccountId: a, toAccountId: b, amount: '10', currency: 'EUR', date: '2026-03-10', description: 't' };
const plan = { cardId: card, categoryId: E, installmentCount: 2, currency: 'EUR', purchaseDate: '2026-03-10', description: 'p', totalAmount: '100' };
const cases = [
  ['same-currency transfer with receivedAmount=999 (ignored, 10 is moved)', 'POST', '/transactions/transfer', { ...tr, receivedAmount: '999' }],
  ['same-currency transfer with receivedCurrency=EUR and receivedAmount=999', 'POST', '/transactions/transfer', { ...tr, receivedAmount: '999', receivedCurrency: 'EUR' }],
  ['installments whose first statement (1900-01) precedes the purchase by 126 years', 'POST', '/transactions/installment-purchase', { ...plan, firstStatementMonth: '1900-01' }],
  ['financedAmount 1 below principal 100 (expense recorded: 1)', 'POST', '/transactions/installment-purchase', { ...plan, financedAmount: '1' }],
  ['account of type CREDIT_CARD, kind ASSET, without a card', 'POST', '/accounts', { name: 'orfa', kind: 'ASSET', type: 'CREDIT_CARD', currency: 'EUR' }],
  ['account in currency ZZZ', 'POST', '/accounts', { name: 'zzz', kind: 'ASSET', type: 'CASH', currency: 'ZZZ' }],
  ['budget limit in currency ZZZ', 'PUT', '/budgets/limits', { month: '2026-03-01', categoryId: E, currency: 'ZZZ', plannedAmount: '5' }],
];
for (const [label, method, path, body] of cases) {
  const r = await api.raw(method, path, body);
  check(`${label} is refused`, true, r.status >= 400);
  console.log(`         status ${r.status}`);
}
finish();
