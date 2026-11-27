import { household, recorder } from './lib.mjs';
const R = recorder('04b-c4-suggest');
const h = await household();
const im = await h.card('Imp', 20, 5);
await h.post('/transactions/expense', { cardId: im.id, categoryId: h.expCat, amount: '300.00', currency: 'EUR', date: '2027-01-10', description: 'compra' });
const batch = await h.post('/imports', { accountId: im.accountId, filename: 'x.csv', content: 'date,description,amount\n2027-01-25,PAGAMENTO,120.00\n2027-01-26,ESTORNO LOJA,15.00\n2027-01-27,ESTORNO DE PAGAMENTO,5.00\n', mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
const prev = await h.get(`/imports/${batch.batchId ?? batch.id}/preview`);
for (const l of (prev.records ?? prev.items ?? prev.rows)) R.log(`  ${l.description}: cardCredit=${JSON.stringify(l.cardCredit)}`);
