import { check, cents, fmt, household, accBal, results } from './lib.mjs';
const h = await household('aud-undo');
const bank = (await h.c.post('/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' })).json.id;
const card = (await h.c.post('/cards', { name: 'Undo', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: bank })).json.id;
let k = 0; const K = () => `aud-undo-${Date.now()}-${++k}`;
console.log('\n== M. Anular o que já fazia pagamento (efeitos em cascata)');
// M1: débito liga fatura de contrato; anular o débito deve reabrir a fatura
const prov = (await h.c.post('/providers', { name: 'Op M', serviceType: 'TELECOM', country: 'PT' })).json;
const kid = (await h.c.post('/contracts', { providerId: prov.id, name: 'Tel M', contractedAmount: '40.00', priceType: 'FIXED', categoryId: h.expense, holderPersonId: h.me, toleranceAmount: '0.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01' })).json.id;
const bill = (await h.c.post('/bills', { providerId: prov.id, contractId: kid, billNumber: 'M1', periodStart: '2026-01-01', periodEnd: '2026-01-31', issueDate: '2026-02-01', dueDate: '2026-02-08', totalAmount: '40.00', currency: 'EUR' })).json.id;
const deb = (await h.c.post('/transactions/expense', { accountId: bank, categoryId: h.expense, amount: '40.00', currency: 'EUR', date: '2026-02-08', description: 'Débito M1' })).json.id;
await h.c.post(`/bills/${bill}/payments`, { transactionId: deb });
let st = (await h.c.get(`/bills/${bill}/settlement`)).json;
check('undo', 'M1: fatura liquidada (paid 40, outstanding 0)', ['40.000000', '0.000000'], [st.paid, st.outstanding]);
let cal = (await h.c.get('/calendar?from=2026-02-01&to=2026-02-28')).json;
console.log('   calendário antes de anular: ' + JSON.stringify(cal.events.filter((e) => e.source === 'BILL').map((e) => [e.date, e.status, e.outstanding])));
const del = await h.c.del(`/transactions/${deb}`, { reason: 'débito duplicado' });
console.log('   anular débito que liquida a fatura: HTTP ' + del.status + ' ' + del.text.slice(0, 120));
st = (await h.c.get(`/bills/${bill}/settlement`)).json;
check('undo', 'M1: após anular o débito, a fatura volta a 40 em aberto', ['0.000000', '40.000000'], [st.paid, st.outstanding]);
cal = (await h.c.get('/calendar?from=2026-02-01&to=2026-02-28')).json;
const billEv = cal.events.filter((e) => e.source === 'BILL').map((e) => [e.status, e.outstanding]);
console.log('   calendário após anular: ' + JSON.stringify(billEv));
check('undo', 'M1: calendário mostra a fatura como em aberto (40)', [['OVERDUE', '40.000000']], billEv);

// M2: cobrança recorrente conciliada; anular a despesa conciliada
const rid = (await h.c.post('/recurring', { name: 'Rec M2', categoryId: h.expense, accountId: bank, expectedAmount: '25.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 20, startDate: '2026-12-20' })).json.id;
const chM2 = (await h.c.get('/recurring')).json.find((r) => r.id === rid).nextCharges[0];
const exp20 = (await h.c.post('/transactions/expense', { accountId: bank, categoryId: h.expense, amount: '25.00', currency: 'EUR', date: '2026-12-20', description: 'Rec M2 pago' })).json.id;
const mt = await h.c.post(`/recurring/charges/${chM2.id}/match`, { transactionId: exp20 });
console.log('   conciliar cobrança 20/12 com despesa: HTTP ' + mt.status);
const d2 = await h.c.del(`/transactions/${exp20}`, { reason: 'engano' });
console.log('   anular despesa conciliada: HTTP ' + d2.status + ' ' + d2.text.slice(0, 100));
const rc = (await h.c.get('/recurring')).json.find((r) => r.id === rid).nextCharges[0];
console.log('   cobrança após anular a despesa: ' + JSON.stringify({ status: rc.status, dueDate: rc.dueDate }));
check('undo', 'M2: cobrança conciliada com despesa anulada volta a esperada (EXPECTED), não fica paga', 'EXPECTED', rc.status);

// M3: devolução de cartão anulada
const R = (await h.c.post('/cards', { name: 'Dev', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: bank })).json.id;
const rp = (await h.c.post('/transactions/expense', { cardId: R, categoryId: h.expense, amount: '100.00', currency: 'EUR', date: '2026-01-25', description: 'Compra dev' })).json.id;
const rf = (await h.c.post('/transactions/card-refund', { cardId: R, categoryId: h.income, amount: '30.00', date: '2026-02-10', description: 'Dev', purchaseTransactionId: rp, idempotencyKey: K() })).json.id;
const st3a = (await h.c.get(`/cards/${R}/statements`)).json.sort((a,b)=>a.closingDate.localeCompare(b.closingDate));
const cdel = await h.c.del(`/transactions/${rf}`, { reason: 'devolução errada' });
console.log('   anular devolução de 30: HTTP ' + cdel.status + ' ' + cdel.text.slice(0, 100));
const st3b = (await h.c.get(`/cards/${R}/statements`)).json.sort((a,b)=>a.closingDate.localeCompare(b.closingDate));
check('undo', 'M3: após anular a devolução, fatura de fevereiro volta a 0 (sem devolução)', ['0.00', '0.00'], [fmt(cents(st3a[1]?.totalAmount)) === '-30.00' ? '0.00' : 'x', fmt(cents(st3b[1]?.totalAmount) ?? 0)].map((v,i)=> i===0 ? fmt(cents(st3b[1]?.totalAmount)) : v));
console.log('   feb total após anular devolução: ' + JSON.stringify(st3b.map(s=>[s.closingDate, s.totalAmount])));
const cards = (await h.c.get('/cards')).json.find((c) => c.id === R);
console.log('   dívida do cartão após anular: ' + cards.currentDebt + ' (esperado 100)');
check('undo', 'M3: dívida do cartão volta a 100 (compra sem devolução)', '100.00', fmt(cents(cards.currentDebt)));

// M4: plano parcelado: anular uma parcela
const P = (await h.c.post('/cards', { name: 'Parc', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: bank })).json.id;
const plan = await h.c.post('/transactions/installment-purchase', { cardId: P, categoryId: h.expense, totalAmount: '90.00', installmentCount: 3, currency: 'EUR', purchaseDate: '2026-03-01', description: 'Parc 90' });
const sp = (await h.c.get(`/cards/${P}/statements`)).json.sort((a,b)=>a.closingDate.localeCompare(b.closingDate));
console.log('   plano 90/3: ' + plan.status + ' faturas ' + JSON.stringify(sp.map(s=>[s.closingDate, s.totalAmount])));
const plans = await h.c.get(`/cards/${P}/statements`);
const txs = (await h.c.get('/transactions?limit=50')).json.items.filter((t) => t.description?.startsWith('Parc 90'));
console.log('   transações da parcela: ' + txs.length + ' ' + JSON.stringify(txs.slice(0,1).map(t=>({id:t.id,status:t.status,installment:t.installment ?? t.installmentPlanId ?? null}))));
if (txs[0]) {
  const d4 = await h.c.del(`/transactions/${txs[0].id}`, { reason: 'parcela errada' });
  console.log('   anular 1.ª parcela: HTTP ' + d4.status + ' ' + d4.text.slice(0,140));
  const sp2 = (await h.c.get(`/cards/${P}/statements`)).json.sort((a,b)=>a.closingDate.localeCompare(b.closingDate));
  console.log('   faturas após: ' + JSON.stringify(sp2.map(s=>[s.closingDate, s.totalAmount])));
  const cs = (await h.c.get('/cards')).json.find((c) => c.id === P);
  console.log('   dívida após anular parcela: ' + cs.currentDebt + ' (plano 90 - 30 = 60 esperado)');
  check('undo', 'M4: anular 1 parcela de 30 reduz a dívida para 60', '60.00', fmt(cents(cs.currentDebt)));
}
console.log('\nFALHAS_PARTE10', results.filter((r) => !r.ok).length, 'de', results.length);
