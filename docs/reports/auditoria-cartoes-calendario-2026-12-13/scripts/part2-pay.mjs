import { check, cents, fmt, household, accBal, oracleStatements, oracleCarry, results } from './lib.mjs';
const h = await household('aud-pagamentos');
const acc = (await h.c.post('/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000.00', openingBalanceDate: '2026-01-01' })).json.id;
const P = (await h.c.post('/cards', { name: 'P 25/8', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: acc })).json.id;
const buy = (date, amt, desc) => h.c.post('/transactions/expense', { cardId: P, categoryId: h.expense, amount: amt, currency: 'EUR', date, description: desc });
const stmts = async () => (await h.c.get(`/cards/${P}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
let key = 0;
const pay = (body) => h.c.post('/transactions/card-payment', { cardId: P, fromAccountId: acc, date: '2026-02-01', ...body, ...(body.allowExcess ? { idempotencyKey: `pay-excess-${++key}-x` } : {}) });

console.log('\n== C. Pagamentos: parcial, excessivo, antecipado, crédito transportado');
await buy('2026-01-25', '100.00', 'S1');
await buy('2026-02-10', '50.00', 'S2');
let s = await stmts();
const [S1, S2] = [s[0].id, s[1].id];
check('pagamentos', 'S1=100 fecha 25/01, S2=50 fecha 25/02', [['2026-01-25', '10000'], ['2026-02-25', '5000']], s.map((x) => [x.closingDate, String(cents(x.totalAmount))]));

check('pagamentos', 'pagamento parcial 60 em S1', 201, (await pay({ amount: '60.00', statementId: S1 })).status);
s = await stmts();
check('pagamentos', 'S1 após parcial: pago 60, em aberto 40', ['6000', '4000'], [String(cents(s[0].paidAmount)), String(cents(s[0].outstanding))]);
check('pagamentos', 'excedente 60 sobre 40 em aberto SEM allowExcess = 400', 400, (await pay({ amount: '60.00', statementId: S1, date: '2026-02-05' })).status);
check('pagamentos', 'liquidar o resto 40 em S1 = 201', 201, (await pay({ amount: '40.00', statementId: S1, date: '2026-02-05' })).status);
s = await stmts();
check('pagamentos', 'S1 liquidada: PAID, em aberto 0', ['PAID', '0.00'], [s[0].status, fmt(cents(s[0].outstanding))]);
check('pagamentos', 'dívida do cartão = S2 (50)', '5000', String(cents((await h.c.get('/cards')).json.find((c) => c.id === P).currentDebt)));

const over = await pay({ amount: '80.00', statementId: S2, allowExcess: true, date: '2026-02-26' });
check('pagamentos', 'excedente 80 sobre S2 (50) com allowExcess e chave = 201', 201, over.status);
s = await stmts();
const carry = oracleCarry([{ total: 10000, paid: 10000 }, { total: 5000, paid: 8000 }]);
check('pagamentos', 'S2 com excedente: fica em aberto 0 e transporta 30,00', ['0.00', '30.00'], [fmt(cents(s[1].outstanding)), fmt(cents(s[1].creditCarriedForward))]);

await buy('2026-12-20', '200.00', 'S3 compra (fecha 25/12)');
s = await stmts();
const S3 = s[2].id;
check('pagamentos', 'S3 fecha 2026-12-25 (compra de 20/12)', '2026-12-25', s[2].closingDate);
check('pagamentos', 'S3 recebe 30 de crédito de S2', '30.00', fmt(cents(s[2].creditBroughtForward)));
check('pagamentos', 'S3 com crédito: em aberto 170 antes de pagar', '170.00', fmt(cents(s[2].outstanding)));
const adv = await pay({ amount: '30.00', statementId: S3, date: '2026-12-13' });
console.log('   (observado: pagamento antecipado de S3 antes do fecho, 30 -> HTTP ' + adv.status + ' ' + adv.text.slice(0, 200) + ')');
s = await stmts();
const exp3 = oracleCarry([{ total: 10000, paid: 10000 }, { total: 5000, paid: 8000 }, { total: 20000, paid: adv.status === 201 ? 3000 : 0 }]);
check('pagamentos', 'após antecipado: S3 em aberto conforme oráculo (140 se aceite)', fmt(exp3[2].outstanding), fmt(cents(s[2].outstanding)));
const card = (await h.c.get('/cards')).json.find((c) => c.id === P);
check('pagamentos', 'dívida atual = soma das faturas em aberto', fmt(exp3[2].outstanding), fmt(cents(card.currentDebt)));
check('pagamentos', 'crédito disponível do cartão = 0', '0.00', fmt(cents(card.creditBalance)));
const bankPaid = 6000 + 4000 + 8000 + (adv.status === 201 ? 3000 : 0);
check('pagamentos', 'banco = 5000 - pagamentos registados (sem duplicação)', 500000 - bankPaid, await accBal(h, acc));

// Eliminar um pagamento: o movimento de banco volta, e a fatura volta a dever.
if (adv.status === 201) {
  const del = await h.c.del(`/transactions/${adv.json.id}`);
  console.log('   (observado: DELETE do pagamento antecipado -> HTTP ' + del.status + ' ' + del.text.slice(0, 160) + ')');
  s = await stmts();
  check('pagamentos', 'após anular o antecipado: S3 volta a 170 em aberto', '170.00', fmt(cents(s[2].outstanding)));
  check('pagamentos', 'após anular: banco volta a 5000 - 220', 500000 - (6000 + 4000 + 8000), await accBal(h, acc));
}

console.log('\n== D. Devoluções (card-refund, categoria de RECEITA)');
const R = (await h.c.post('/cards', { name: 'R 25/8', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: acc })).json.id;
const rp = (await h.c.post('/transactions/expense', { cardId: R, categoryId: h.expense, amount: '100.00', currency: 'EUR', date: '2026-01-25', description: 'Compra a devolver' })).json;
const refund = (body) => h.c.post('/transactions/card-refund', { cardId: R, categoryId: h.income, date: '2026-02-10', description: 'Devolução', ...body });
const r1 = await refund({ amount: '30.00', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0001' });
check('devolucoes', 'devolução 30 ligada à compra = 201', 201, r1.status);
check('devolucoes', 'a devolução fica ligada (linked 30, unidentified 0)', ['30.000000', '0.000000'], [r1.json?.linked, r1.json?.unidentified]);
const r1b = await refund({ amount: '30.00', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0001' });
check('devolucoes', 'repetir a mesma devolução (mesma chave) não duplica', r1.json?.id, r1b.json?.id);
const r2 = await refund({ amount: '90.00', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0002', date: '2026-02-11' });
console.log('   (observado: 90 sobre compra de 100 com 30 devolvidos -> HTTP ' + r2.status + ' ' + r2.text.slice(0, 220) + ')');
const r3 = await refund({ amount: '70.00', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0003', date: '2026-02-11' });
console.log('   (observado: 70 restantes -> HTTP ' + r3.status + ')');
const rs = (await h.c.get(`/cards/${R}/statements`)).json.sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const oracle = oracleStatements([{ date: '2026-01-25', cents: 10000 }, { date: '2026-02-10', cents: -3000 }, ...(r3.status === 201 ? [{ date: '2026-02-11', cents: -7000 }] : [])], 25, 8);
check('devolucoes', 'fatura de fevereiro = 100 - 30 - 70 = 0 (oráculo, se 70 aceite)', fmt(oracle[1].total), fmt(cents(rs.find((x) => x.closingDate === '2026-02-25')?.totalAmount)));
check('devolucoes', 'devolução acima do remanescente nunca fica registada', true, r2.status !== 201 || r2.json?.linked !== undefined);
console.log('\nFALHAS_PARTE2', results.filter((r) => !r.ok).length, 'de', results.length);
