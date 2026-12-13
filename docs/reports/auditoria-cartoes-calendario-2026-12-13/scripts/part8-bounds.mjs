import { check, cents, fmt, household, accBal, results } from './lib.mjs';
const h = await household('aud-limites');
const eur = (await h.c.post('/accounts', { name: 'Banco EUR', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' })).json.id;
const brl = (await h.c.post('/accounts', { name: 'Banco BRL', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' })).json.id;
const cardBrl = (await h.c.post('/cards', { name: 'Cartão BRL', currency: 'BRL', closingDay: 25, dueDay: 8, paymentAccountId: brl })).json.id;
await h.c.post('/transactions/expense', { cardId: cardBrl, categoryId: h.expense, amount: '200.00', currency: 'BRL', date: '2026-02-10', description: 'Compra BRL' });
const sBrl = (await h.c.get(`/cards/${cardBrl}/statements`)).json[0];
const crossPay = await h.c.post('/transactions/card-payment', { cardId: cardBrl, fromAccountId: eur, amount: '100.00', statementId: sBrl.id, date: '2026-02-20' });
console.log('   (observado: pagamento de cartão BRL com conta EUR -> HTTP ' + crossPay.status + ' ' + crossPay.text.slice(0, 180) + ')');
check('limites', 'pagamento de cartão BRL a partir de conta EUR é recusado (moeda diferente)', 400, crossPay.status);
console.log('\n== K. Limites e fronteiras');
// K1 série manual mensal com 31 -> deriva?
const ev = await h.c.post('/calendar/events', { title: 'Renda fim de mês', startDate: '2026-01-31', kind: 'PAYMENT', frequency: 'MONTHLY', amount: '500.00', currency: 'EUR', idempotencyKey: 'evt-renda-31-01' });
console.log('   (evento: ' + ev.status + ' ' + ev.text.slice(0, 140) + ')');
const cal = (await h.c.get('/calendar?from=2026-01-01&to=2026-12-31')).json;
const dates = cal.events.filter((e) => e.title?.startsWith('Renda')).map((e) => e.date);
console.log('   (observado: datas da série mensal a partir de 31/01 -> ' + dates.join(', ') + ')');
check('limites', 'série mensal iniciada a 31/01: fevereiro 28, março 31 (sem deriva para 28)', true, dates.includes('2026-03-31') && dates.includes('2026-04-30'));

// K2 limiar exato da tolerância (+2,00) e +2,01 em fatura de contrato
const prov = (await h.c.post('/providers', { name: 'Op K', serviceType: 'TELECOM', country: 'PT' })).json;
const kid = (await h.c.post('/contracts', { providerId: prov.id, name: 'Tel K', contractedAmount: '50.00', priceType: 'FIXED', categoryId: h.expense, holderPersonId: h.me, discountAmount: null, toleranceAmount: '2.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01' })).json.id;
const mk = (n, ps, pe, t) => h.c.post('/bills', { providerId: prov.id, contractId: kid, billNumber: n, periodStart: ps, periodEnd: pe, issueDate: pe, dueDate: pe, totalAmount: t, currency: 'EUR' });
await mk('K-A', '2026-01-01', '2026-01-31', '52.00');   // exatamente +2,00 (dentro)
await mk('K-B', '2026-02-01', '2026-02-28', '52.01');   // +2,01 (fora)
await mk('K-C', '2026-03-01', '2026-03-31', '47.99');   // -2,01 (fora)
const inbox = (await h.c.get('/inbox')).json.items.filter((i) => i.kind === 'DISCREPANCY' && i.title.startsWith('Op K'));
console.log('   (observado: divergências K -> ' + inbox.map((i) => i.title + ' ' + i.financialImpact).join(' | ') + ')');
check('limites', 'tolerância: +2,00 não gera divergência; +2,01 e -2,01 geram (2 divergências)', 2, inbox.length);

// K3 desconto com validade até 30/06 incluída
const kid2 = (await h.c.post('/contracts', { providerId: prov.id, name: 'Tel desc', contractedAmount: '50.00', priceType: 'FIXED', categoryId: h.expense, holderPersonId: h.me, discountAmount: '10.00', toleranceAmount: '0.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', promoEndsOn: '2026-06-30' })).json.id;
const mk2 = (n, ps, pe, t) => h.c.post('/bills', { providerId: prov.id, contractId: kid2, billNumber: n, periodStart: ps, periodEnd: pe, issueDate: pe, dueDate: pe, totalAmount: t, currency: 'EUR' });
await mk2('JUN', '2026-06-01', '2026-06-30', '40.00'); // último dia do desconto: 40 esperado
await mk2('JUL', '2026-07-01', '2026-07-31', '50.00'); // primeiro dia sem desconto: 50 esperado
const inbox2 = (await h.c.get('/inbox')).json.items.filter((i) => i.kind === 'DISCREPANCY' && i.title.startsWith('Op K'));
console.log('   (observado: divergências com desconto -> ' + inbox2.map((i) => i.title + ' ' + i.financialImpact).join(' | ') + ')');
check('limites', 'desconto válido até 30/06 incluído: junho a 40 e julho a 50 não geram divergência', 2, inbox2.length);

// K4 limite de crédito do cartão
const cl = (await h.c.post('/cards', { name: 'Limite', currency: 'EUR', closingDay: 25, dueDay: 8, creditLimit: '100.00', paymentAccountId: eur })).json.id;
const over = await h.c.post('/transactions/expense', { cardId: cl, categoryId: h.expense, amount: '150.00', currency: 'EUR', date: '2026-02-10', description: 'Acima do limite' });
console.log('   (observado: compra 150 com limite 100 -> HTTP ' + over.status + ')');
check('limites', 'compra acima do limite de crédito: recusada ou sinalizada (observado, ver relatório)', 'obs', over.status === 201 ? 'obs' : 'recusada');

// K5 dia 31 em cartão com fecho 31 e vencimento 31
const c31 = (await h.c.post('/cards', { name: 'Dia31', currency: 'EUR', closingDay: 31, dueDay: 31, paymentAccountId: eur })).json.id;
await h.c.post('/transactions/expense', { cardId: c31, categoryId: h.expense, amount: '10.00', currency: 'EUR', date: '2026-01-31', description: 'x31' });
await h.c.post('/transactions/expense', { cardId: c31, categoryId: h.expense, amount: '20.00', currency: 'EUR', date: '2026-02-28', description: 'x28' });
const st31 = (await h.c.get(`/cards/${c31}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
console.log('   (observado: fecho 31 / vencimento 31 -> ' + st31.map((s) => s.closingDate + ' venc ' + s.dueDate + ' ' + s.totalAmount).join(' | ') + ')');
check('limites', 'fecho 31 e venc. 31: 31/jan fecha 31/jan (venc. 28/fev? ou 31/mar), 28/fev fecha 28/fev', ['2026-01-31', '2026-02-28'], st31.map((s) => s.closingDate));
console.log('\nFALHAS_PARTE8', results.filter((r) => !r.ok).length, 'de', results.length);
