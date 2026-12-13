import { check, cents, fmt, household, accBal, results } from './lib.mjs';
const h = await household('aud-contratos');
const bank = (await h.c.post('/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' })).json.id;
let k = 0; const key = () => `aud-ctr-${Date.now()}-${++k}`;
console.log('\n== H. Contratos, descontos, tolerâncias, faturas e débitos');
const prov = (await h.c.post('/providers', { name: 'Operadora Fictícia', serviceType: 'TELECOM', country: 'PT' })).json;
const K = await h.c.post('/contracts', { providerId: prov.id, name: 'Telemóvel', contractedAmount: '50.00', priceType: 'FIXED', categoryId: h.expense, holderPersonId: h.me, discountAmount: '10.00', toleranceAmount: '2.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', promoEndsOn: '2026-06-30' });
check('contratos', 'criar contrato com desconto até 30/06 = 201', 201, K.status);
const kid = K.json?.id;
const bill = (num, ps, pe, issue, due, total) => h.c.post('/bills', { providerId: prov.id, contractId: kid, billNumber: num, periodStart: ps, periodEnd: pe, issueDate: issue, dueDate: due, totalAmount: total, currency: 'EUR' });
const jan = await bill('JAN', '2026-01-01', '2026-01-31', '2026-02-01', '2026-02-08', '40.00');
const feb = await bill('FEV', '2026-02-01', '2026-02-28', '2026-03-01', '2026-03-08', '41.50');
const mar = await bill('MAR', '2026-03-01', '2026-03-31', '2026-04-01', '2026-04-08', '50.00');
const jul = await bill('JUL', '2026-07-01', '2026-07-31', '2026-08-01', '2026-08-08', '40.00');
check('contratos', 'criar 4 faturas = 201', [201, 201, 201, 201], [jan.status, feb.status, mar.status, jul.status]);
const audit = (await h.c.get(`/contracts/${kid}/audit`)).json;
console.log('   (observado: auditoria do contrato -> ' + JSON.stringify(audit).slice(0, 900) + ')');
const hist = (await h.c.get(`/contracts/${kid}/history`)).json;
console.log('   (observado: histórico -> ' + JSON.stringify(hist).slice(0, 300) + ')');

const dj = (await h.c.post('/transactions/expense', { accountId: bank, categoryId: h.expense, amount: '40.00', currency: 'EUR', date: '2026-02-08', description: 'Débito Operadora jan' })).json;
const link1 = await h.c.post(`/bills/${jan.json.id}/payments`, { transactionId: dj.id });
check('contratos', 'ligar débito 40 à fatura de janeiro (40) = 200/201', true, link1.status === 200 || link1.status === 201);
const set1 = (await h.c.get(`/bills/${jan.json.id}/settlement`)).json;
console.log('   (observado: liquidação jan -> ' + JSON.stringify(set1).slice(0, 400) + ')');
const again = await h.c.post(`/bills/${feb.json.id}/payments`, { transactionId: dj.id });
check('contratos', 'mesmo débito já totalmente atribuído não pode ir para fevereiro', 400, again.status);

const dm = (await h.c.post('/transactions/expense', { accountId: bank, categoryId: h.expense, amount: '100.00', currency: 'EUR', date: '2026-03-08', description: 'Débito fev+mar' })).json;
const lf = await h.c.post(`/bills/${feb.json.id}/payments`, { transactionId: dm.id, amount: '41.50' });
check('contratos', 'atribuir 41,50 a fevereiro (dentro da tolerância) = 200/201', true, lf.status === 200 || lf.status === 201);
const lm = await h.c.post(`/bills/${mar.json.id}/payments`, { transactionId: dm.id, amount: '50.00' });
check('contratos', 'atribuir 50,00 a março = 200/201', true, lm.status === 200 || lm.status === 201);
const over = await h.c.post(`/bills/${jul.json.id}/payments`, { transactionId: dm.id, amount: '20.00' });
check('contratos', 'atribuir mais do que o que falta no débito (8,50 restam) = 400', 400, over.status);
const overBill = await h.c.post(`/bills/${mar.json.id}/payments`, { transactionId: dm.id, amount: '8.50' });
console.log('   (observado: 8,50 extra para março já liquidada -> HTTP ' + overBill.status + ' ' + overBill.text.slice(0, 180) + ')');

const sumBank = await accBal(h, bank);
check('contratos', 'banco: 1000 - 40 - 100 (débitos registados, sem duplicar)', 100000 - 14000, sumBank);

const contracts = (await h.c.get('/contracts')).json;
console.log('   (observado: lista de contratos -> ' + JSON.stringify(contracts).slice(0, 500) + ')');
const bills = (await h.c.get(`/contracts/${kid}/bills`)).json;
console.log('   (observado: faturas do contrato -> ' + JSON.stringify(bills).slice(0, 500) + ')');
console.log('\nFALHAS_PARTE5', results.filter((r) => !r.ok).length, 'de', results.length);
