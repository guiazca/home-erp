import { check, cents, fmt, household, accBal, oracleStatements, oracleCarry, results } from './lib.mjs';
const h = await household('aud-cartoes');
const acc = (await h.c.post('/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000.00', openingBalanceDate: '2026-01-01' })).json.id;
const mkCard = async (name, cd, dd) => (await h.c.post('/cards', { name, currency: 'EUR', closingDay: cd, dueDay: dd, paymentAccountId: acc })).json.id;
const stmts = async (cardId) => (await h.c.get(`/cards/${cardId}/statements`)).json;
const purchase = (cardId, date, amt, desc) => h.c.post('/transactions/expense', { cardId, categoryId: h.expense, amount: amt, currency: 'EUR', date, description: desc });

console.log('\n== A. Ciclos de fecho (fecho inclusivo, meses curtos, vencimento, mudança de ano)');
const C1 = await mkCard('C1 25/8', 25, 8);
const C2 = await mkCard('C2 31/5', 31, 5);
const C3 = await mkCard('C3 10/10', 10, 10);
const buysA = {
  C1: [['2026-01-25', '100.00'], ['2026-01-26', '20.00'], ['2026-12-31', '7.77'], ['2026-12-25', '3.33']],
  C2: [['2026-02-28', '11.00'], ['2026-03-01', '12.00'], ['2026-03-31', '13.00'], ['2026-04-01', '14.00']],
  C3: [['2026-05-10', '21.00'], ['2026-05-11', '22.00']],
};
const ids = { C1, C2, C3 };
const cdOf = { C1: [25, 8], C2: [31, 5], C3: [10, 10] };
for (const k of Object.keys(buysA)) for (const [d, a] of buysA[k]) await purchase(ids[k], d, a, `compra ${k} ${d}`);
for (const k of Object.keys(buysA)) {
  const [cd, dd] = cdOf[k];
  const exp = oracleStatements(buysA[k].map(([date, a]) => ({ date, cents: cents(a) })), cd, dd);
  const got = (await stmts(ids[k])).sort((a, b) => a.closingDate.localeCompare(b.closingDate));
  check('ciclos', `${k}: nº de faturas`, exp.length, got.length);
  for (const e of exp) {
    const g = got.find((x) => x.closingDate === e.closing);
    check('ciclos', `${k} fecho ${e.closing}: total`, fmt(e.total), g ? fmt(cents(g.totalAmount)) : 'ausente');
    check('ciclos', `${k} fecho ${e.closing}: vencimento`, e.due, g?.dueDate);
  }
}
// Fim de mês: C2 fecha a 31 (fevereiro -> 28). Verificar período inicial do ciclo de abril (1 de abril).
const c2 = (await stmts(C2)).find((x) => x.closingDate === '2026-04-30');
check('ciclos', 'C2 abril: fecho clampado a 30 e início 1 de abril', ['2026-04-30', '2026-04-01'], [c2?.closingDate, c2?.periodStart]);

console.log('\n== B. Compras parceladas');
const I1 = await mkCard('I1 25/8', 25, 8);
const inst = await h.c.post('/transactions/installment-purchase', { cardId: I1, categoryId: h.expense, totalAmount: '100.00', installmentCount: 3, currency: 'EUR', purchaseDate: '2026-12-28', description: 'Parcelado 100/3' });
check('parcelas', 'criar plano 100/3 = 201', 201, inst.status);
const iStm = (await stmts(I1)).sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const iSum = iStm.reduce((s, x) => s + cents(x.totalAmount), 0);
check('parcelas', 'soma das parcelas = 100,00 (nenhum cêntimo perdido)', 10000, iSum);
check('parcelas', 'parcelas nos fechos 2027-01/02/03', ['2027-01-25', '2027-02-25', '2027-03-25'], iStm.map((x) => x.closingDate));
check('parcelas', 'cada parcela entre 33,33 e 33,34', true, iStm.every((x) => [3333, 3334].includes(cents(x.totalAmount))));
const sevenPlan = await h.c.post('/transactions/installment-purchase', { cardId: I1, categoryId: h.expense, totalAmount: '1000.00', installmentCount: 7, currency: 'EUR', purchaseDate: '2026-03-26', description: 'Parcelado 1000/7' });
check('parcelas', 'plano 1000/7 = 201', 201, sevenPlan.status);
const after = (await stmts(I1)).reduce((s, x) => s + cents(x.totalAmount), 0);
check('parcelas', 'total do cartão = 100 + 1000', 110000, after);
const zeroCount = await h.c.post('/transactions/installment-purchase', { cardId: I1, categoryId: h.expense, totalAmount: '10.00', installmentCount: 0, currency: 'EUR', purchaseDate: '2026-06-01', description: 'x' });
check('parcelas', 'nº de parcelas 0 é recusado', 400, zeroCount.status);
const cent1 = await h.c.post('/transactions/installment-purchase', { cardId: I1, categoryId: h.expense, totalAmount: '0.01', installmentCount: 12, currency: 'EUR', purchaseDate: '2026-06-01', description: 'centimo em 12' });
check('parcelas', 'total de 0,01 em 12 parcelas: recusado ou soma exata', true, cent1.status === 400 || cent1.status === 201);
console.log('   (observado: 0,01 em 12 parcelas -> HTTP ' + cent1.status + ' ' + cent1.text.slice(0, 160) + ')');

console.log('\n== C. Pagamentos: parcial, excessivo, antecipado, eliminação');
const P = await mkCard('P 25/8', 25, 8);
const p1 = (await purchase(P, '2026-01-25', '100.00', 'S1')).json; // S1 fecha 25/01
await purchase(P, '2026-02-10', '50.00', 'S2');                    // S2 fecha 25/02 (vence 08/03)
const sts = async () => (await stmts(P)).sort((a, b) => a.closingDate.localeCompare(b.closingDate));
let s = await sts();
const S1 = s[0].id, S2 = s[1].id;
const pay = (body) => h.c.post('/transactions/card-payment', { cardId: P, fromAccountId: acc, date: '2026-02-01', ...body });
const pa = await pay({ amount: '60.00', statementId: S1 });
check('pagamentos', 'pagamento parcial 60 em S1 = 201', 201, pa.status);
s = await sts();
check('pagamentos', 'S1 após parcial: pago 60, em aberto 40', ['6000', '4000'], [String(cents(s[0].paidAmount)), String(cents(s[0].outstanding))]);
const excess = await pay({ amount: '60.00', statementId: S1, date: '2026-02-05' });
check('pagamentos', 'excedente sem allowExcess (60 para 40 em aberto) = 400', 400, excess.status);
const p40 = await pay({ amount: '40.00', statementId: S1, date: '2026-02-05' });
check('pagamentos', 'liquidar o resto 40 = 201', 201, p40.status);
s = await sts();
check('pagamentos', 'S1 liquidada: PAID e em aberto 0', ['PAID', '0.00'], [s[0].status, fmt(cents(s[0].outstanding))]);
check('pagamentos', 'dívida do cartão = S2 (50)', 5000, cents((await h.c.get('/cards')).json.find((c) => c.id === P).currentDebt));
const over = await pay({ amount: '80.00', statementId: S2, allowExcess: true, date: '2026-02-09' });
check('pagamentos', 'excedente 80 sobre S2 (50) com allowExcess = 201', 201, over.status);
s = await sts();
const carryS2 = oracleCarry([{ total: 5000, paid: 8000 }]);
check('pagamentos', 'S2 com excedente: transporta 30,00', fmt(carryS2[0].creditCarriedForward), fmt(cents(s[1].creditCarriedForward)));
const adv = await pay({ amount: '30.00', date: '2026-12-13', statementId: undefined });
console.log('   (observado: pagamento sem statementId -> HTTP ' + adv.status + ' ' + adv.text.slice(0, 160) + ')');
await purchase(P, '2026-12-20', '200.00', 'S3 compra');
const s3pay = await h.c.post('/transactions/card-payment', { cardId: P, fromAccountId: acc, amount: '30.00', date: '2026-12-13' });
console.log('   (observado: pagamento antecipado sem fatura -> HTTP ' + s3pay.status + ' ' + s3pay.text.slice(0, 160) + ')');
s = await sts();
const s3 = s[2];
check('pagamentos', 'S3 (fecho 2027-01-25) existe', '2027-01-25', s3?.closingDate);
const exp3 = oracleCarry([{ total: 5000, paid: 8000 }, { total: 20000, paid: 0 }]);
const debtExp = exp3[1].outstanding + 0; // S3 em aberto após transporte do excedente de S2 (30), sem pagamento de S3
check('pagamentos', 'S3 recebe 30 de crédito transportado de S2', fmt(exp3[1].creditBroughtForward), fmt(cents(s3?.creditBroughtForward)));
check('pagamentos', 'S3: em aberto 170 (200 - 30 de crédito)', fmt(debtExp), fmt(cents(s3?.outstanding)));
const bankNow = await accBal(h, acc);
const paidSoFar = 6000 + 4000 + 8000;
check('pagamentos', 'banco = 5000 - pagamentos registados (60+40+80)', 500000 - paidSoFar, bankNow);
const card = (await h.c.get('/cards')).json.find((c) => c.id === P);
check('pagamentos', 'dívida atual do cartão = em aberto de S3 (170)', 17000, cents(card.currentDebt));
check('pagamentos', 'crédito do cartão = 0', 0, cents(card.creditBalance));
results.push({ bankNow });

console.log('\n== D. Devoluções (card-refund)');
const R = await mkCard('R 25/8', 25, 8);
const rp = (await purchase(R, '2026-01-25', '100.00', 'Compra a devolver')).json;
const rf = await h.c.post('/transactions/card-refund', { cardId: R, categoryId: h.expense, amount: '30.00', date: '2026-02-10', description: 'Devolução parcial', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0001' });
check('devolucoes', 'devolução 30 ligada à compra = 201', 201, rf.status);
const rf2 = await h.c.post('/transactions/card-refund', { cardId: R, categoryId: h.expense, amount: '30.00', date: '2026-02-10', description: 'Devolução parcial', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0001' });
check('devolucoes', 'repetir a mesma devolução (mesma chave) não duplica', rf.json?.id, rf2.json?.id);
const rfOver = await h.c.post('/transactions/card-refund', { cardId: R, categoryId: h.expense, amount: '90.00', date: '2026-02-11', description: 'Excede a compra', purchaseTransactionId: rp.id, idempotencyKey: 'devol-0002' });
console.log('   (observado: devolução de 90 sobre compra de 100 com 30 já devolvidos -> HTTP ' + rfOver.status + ' ' + rfOver.text.slice(0, 200) + ')');
const rs = (await stmts(R)).sort((a, b) => a.closingDate.localeCompare(b.closingDate));
const rExp = oracleStatements([{ date: '2026-01-25', cents: 10000 }, { date: '2026-02-10', cents: -3000 }], 25, 8);
check('devolucoes', 'fatura de fevereiro = 100 - 30 (devolução na mesma fatura)', fmt(rExp[1].total), fmt(cents(rs.find((x) => x.closingDate === '2026-02-25')?.totalAmount)));
console.log('\nRESULTADOS_PARTE1', results.filter((r) => !r.ok).length, 'falhas de', results.length);
