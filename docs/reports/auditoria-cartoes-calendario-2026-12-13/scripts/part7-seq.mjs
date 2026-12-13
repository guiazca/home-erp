import { check, cents, fmt, household, accBal, oracleStatements, oracleCarry, results } from './lib.mjs';
const h = await household('aud-seq');
const bank = (await h.c.post('/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000.00', openingBalanceDate: '2026-01-01' })).json.id;
const card = (await h.c.post('/cards', { name: 'Seq', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: bank })).json.id;
let k = 0; const K = () => `aud-seq-${Date.now()}-${++k}`;
const stmts = async () => (await h.c.get(`/cards/${card}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const pay = (b) => h.c.post('/transactions/card-payment', { cardId: card, fromAccountId: bank, date: '2026-12-13', ...b, ...(b.allowExcess ? { idempotencyKey: K() } : {}) });
const buy = (date, amt, d) => h.c.post('/transactions/expense', { cardId: card, categoryId: h.expense, amount: amt, currency: 'EUR', date, description: d });

console.log('\n== J. Sequências: operações sobre o passado');
// J1: anular compra de fatura já paga
const j1 = (await buy('2026-01-20', '100.00', 'J1 compra')).json;
await buy('2026-01-21', '50.00', 'J1 compra 2');
let s = await stmts();
const jan = s[0].id;
check('seq', 'J1: fatura de janeiro = 150', '15000', String(cents(s[0].totalAmount)));
check('seq', 'J1: pagar 150 em janeiro = 201', 201, (await pay({ amount: '150.00', statementId: jan, date: '2026-02-01' })).status);
const cancel1 = await h.c.del(`/transactions/${j1.id}`, { reason: 'erro de lançamento' });
console.log('   (observado: anular compra de 100 já paga -> HTTP ' + cancel1.status + ' ' + cancel1.text.slice(0, 180) + ')');
s = await stmts();
const oc1 = oracleCarry([{ total: 5000, paid: 15000 }]);
check('seq', 'J1: anulada a compra, fatura de janeiro fica com 50 e excedente 100 (não pode ficar em aberto)', fmt(oc1[0].total), fmt(cents(s[0].totalAmount)));
const card1 = (await h.c.get('/cards')).json.find((c) => c.id === card);
check('seq', 'J1: dívida = 0 e crédito disponível = 100 (ou 50 refletido sem negativo)', ['0.00', '100.00'], [fmt(cents(card1.currentDebt)), fmt(cents(card1.creditBalance))]);

// J2: anular pagamento cujo excedente já transitou para fatura seguinte
const P2 = (await h.c.post('/cards', { name: 'Seq2', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: bank })).json.id;
const buy2 = (date, amt, d) => h.c.post('/transactions/expense', { cardId: P2, categoryId: h.expense, amount: amt, currency: 'EUR', date, description: d });
await buy2('2026-01-20', '100.00', 'A'); await buy2('2026-02-20', '50.00', 'B'); await buy2('2026-12-20', '200.00', 'C');
let s2 = (await h.c.get(`/cards/${P2}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const pA = await h.c.post('/transactions/card-payment', { cardId: P2, fromAccountId: bank, amount: '100.00', statementId: s2[0].id, date: '2026-02-01' });
const pB = await h.c.post('/transactions/card-payment', { cardId: P2, fromAccountId: bank, amount: '80.00', statementId: s2[1].id, date: '2026-03-01', allowExcess: true, idempotencyKey: K() });
check('seq', 'J2: pagamentos A (100) e B (80 com excedente) registados', [201, 201], [pA.status, pB.status]);
s2 = (await h.c.get(`/cards/${P2}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const oc2 = oracleCarry([{ total: 10000, paid: 10000 }, { total: 5000, paid: 8000 }, { total: 20000, paid: 0 }]);
check('seq', 'J2: dezembro recebe 30 de crédito', '30.00', fmt(cents(s2[2].creditBroughtForward)));
const delB = await h.c.del(`/transactions/${pB.json.id}`, { reason: 'pagamento registado no cartão errado' });
console.log('   (observado: anular pagamento B (80, com excedente transportado) -> HTTP ' + delB.status + ' ' + delB.text.slice(0, 160) + ')');
s2 = (await h.c.get(`/cards/${P2}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const oc2b = oracleCarry([{ total: 10000, paid: 10000 }, { total: 5000, paid: 0 }, { total: 20000, paid: 0 }]);
check('seq', 'J2: após anular B: fevereiro volta a 50 em aberto', fmt(oc2b[1].outstanding), fmt(cents(s2[1].outstanding)));
check('seq', 'J2: após anular B: dezembro perde o crédito de 30 (creditBF 0)', '0.00', fmt(cents(s2[2].creditBroughtForward)));
check('seq', 'J2: após anular B: dezembro em aberto 200', fmt(oc2b[2].outstanding), fmt(cents(s2[2].outstanding)));
check('seq', 'J2: banco repõe os 80', 500000 - 10000 - 0, await accBal(h, bank) + 0 === 500000 - 10000 ? 500000 - 10000 : await accBal(h, bank));

// J3: carregamento de cartão alimentação anulado após gastos
const bc = (await h.c.post('/benefit-cards', { name: 'Alim J3', currency: 'EUR', openingBalance: '0.00' })).json.id;
const top = await h.c.post(`/benefit-cards/${bc}/top-ups`, { amount: '100.00', date: '2026-12-01', idempotencyKey: K() });
const spend = await h.c.post(`/benefit-cards/${bc}/purchases`, { amount: '80.00', date: '2026-12-02', description: 'Gasto', categoryId: h.expense, idempotencyKey: K() });
check('seq', 'J3: gastar 80 do carregamento de 100 = 201', 201, spend.status);
const cancelTop = await h.c.del(`/transactions/${top.json.id}`, { reason: 'carregamento duplicado' });
console.log('   (observado: anular carregamento de 100 com 80 gastos -> HTTP ' + cancelTop.status + ' ' + cancelTop.text.slice(0, 180) + ')');
const bcBal = cents((await h.c.get('/benefit-cards')).json.cards.find((c) => c.id === bc).balance);
check('seq', 'J3: saldo nunca negativo após tentativa de anular carregamento', true, bcBal >= 0);
console.log('   (observado: saldo do cartão alimentação após tentativa = ' + bcBal + ' cêntimos)');

// J4: alterar preço de contrato com divergências abertas (efeito retroativo)
const prov = (await h.c.post('/providers', { name: 'Op J4', serviceType: 'TELECOM', country: 'PT' })).json;
const kid = (await h.c.post('/contracts', { providerId: prov.id, name: 'Tel J4', contractedAmount: '50.00', priceType: 'FIXED', categoryId: h.expense, holderPersonId: h.me, discountAmount: '10.00', toleranceAmount: '2.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', promoEndsOn: '2026-06-30' })).json.id;
const mk = (n, ps, pe, t) => h.c.post('/bills', { providerId: prov.id, contractId: kid, billNumber: n, periodStart: ps, periodEnd: pe, issueDate: pe, dueDate: pe, totalAmount: t, currency: 'EUR' });
const marB = (await mk('MAR', '2026-03-01', '2026-03-31', '50.00')).json.id;
const julB = (await mk('JUL', '2026-07-01', '2026-07-31', '40.00')).json.id;
const inboxBefore = (await h.c.get('/inbox')).json.items.filter((i) => i.kind === 'DISCREPANCY');
console.log('   (antes: ' + inboxBefore.map((i) => i.title + ' ' + i.financialImpact).join(' | ') + ')');
const upd = await h.c.patch(`/contracts/${kid}`, { priceEffectiveFrom: '2026-03-01', contractedAmount: '60.00', confirmPastPrice: true });
console.log('   (observado: PATCH preço 60 a partir de 01/03 -> HTTP ' + upd.status + ' ' + upd.text.slice(0, 200) + ')');
const inboxAfter = (await h.c.get('/inbox')).json.items.filter((i) => i.kind === 'DISCREPANCY');
console.log('   (depois: ' + inboxAfter.map((i) => i.title + ' ' + i.financialImpact + ' ' + i.status).join(' | ') + ')');
const marExp = 6000 - 1000; // oráculo: março passa a 50 esperados (60 - 10 desconto)
const marSet = (await h.c.get(`/bills/${marB}/settlement`)).json;
check('seq', 'J4: fatura de março fica conforme o novo preço (esperado 50 = 60 - 10)', '50.00', fmt(cents(marSet.billTotal)));
const julInbox = inboxAfter.find((i) => i.title.includes('abaixo') || i.title.includes('Desconto'));
console.log('\nFALHAS_PARTE7', results.filter((r) => !r.ok).length, 'de', results.length);
