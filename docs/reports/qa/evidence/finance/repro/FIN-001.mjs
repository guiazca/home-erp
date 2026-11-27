// FIN-001: the transaction list shows the FEE as the amount of a transfer.
// usage: node FIN-001.mjs <apiBase>   (instance with registration open)
import { household, check, finish, S, D } from './_lib.mjs';
const { api, cat, account } = await household();
const a = await account('Origem'), b = await account('Destino'), br = await account('Destino BRL', 'BRL');
const fee = cat('Impostos e taxas / Taxas bancárias');
await api.ok('POST', '/transactions/transfer', { fromAccountId: a, toAccountId: b, amount: '500', currency: 'EUR', feeAmount: '2.50', feeCategoryId: fee, date: '2026-03-10', description: 'transferencia com tarifa' });
await api.ok('POST', '/transactions/transfer', { fromAccountId: a, toAccountId: br, amount: '100', currency: 'EUR', receivedAmount: '590', receivedCurrency: 'BRL', feeAmount: '3.75', feeCategoryId: fee, date: '2026-03-11', description: 'internacional com tarifa' });
const items = (await api.ok('GET', '/transactions?kind=TRANSFER')).items;
const row = (d) => { const i = items.find((x) => x.description === d); return { amount: S(D(i.amount)), currency: i.currency, category: i.category?.name ?? null }; };
check('domestic transfer of 500.00 EUR', { amount: '500.000000', currency: 'EUR', category: null }, row('transferencia com tarifa'));
const cross = row('internacional com tarifa');
check('cross-currency transfer of 100.00 EUR (amount sent, source currency)', { amount: '100.000000', currency: 'EUR' }, { amount: cross.amount, currency: cross.currency });
finish();
