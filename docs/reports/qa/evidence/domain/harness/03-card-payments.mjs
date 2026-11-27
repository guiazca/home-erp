import { household, cardInvariants, snapshot, sql, recorder } from './lib.mjs';
const R = recorder('03-card-payments');
const h = await household();
const bank = await h.account('Banco');
const bank2 = await h.account('Banco 2');
const inv = async (c, label) => R.check(`invariants: ${label}`, [], await cardInvariants(h, c), true);
const st = async (c) => Object.fromEntries((await h.get(`/cards/${c.id}/statements`)).map((s) => [s.closingDate, s]));
const row = (s) => s && [s.totalAmount, s.paidAmount, s.creditApplied, s.outstanding, s.creditCarriedForward, s.status].map((x) => x.replace(/(\.\d\d)0000$/, '$1')).join(' | ');
const buy = (c, amount, date, d = 'compra') => h.post('/transactions/expense', { cardId: c.id, categoryId: h.expCat, amount, currency: 'EUR', date, description: d });
const pay = (c, amount, date, extra = {}) => h.api.post('/transactions/card-payment', { cardId: c.id, fromAccountId: bank, amount, date, ...extra });
const code = (r) => `${r.status}${r.status >= 400 ? ' ' + (r.json?.detail ?? r.json?.message ?? '') : ''}`;
const bal = async (id) => (await h.get('/accounts')).find((a) => a.id === id).balance;

R.section('partial / full / over / credit carried (hand values)');
const c = await h.card('A', 20, 5);
await buy(c, '100.00', '2027-01-10'); await buy(c, '200.00', '2027-02-10'); await buy(c, '50.00', '2027-03-10');
let s = await st(c);
let r = await pay(c, '30.00', '2027-02-01', { statementId: s['2027-01-20'].id }); R.check('partial 30', 201, r.status); await inv(c, 'partial');
R.check('Jan after partial: total|paid|applied|open|cf|status', '100.00 | 30.00 | 0.00 | 70.00 | 0.00 | PARTIALLY_PAID', row((await st(c))['2027-01-20']));
r = await pay(c, '70.00', '2027-02-02'); R.check('no statementId goes to oldest owing', s['2027-01-20'].id, sql(`select "cardStatementId" from transactions where id='${r.json.id}'`)[0][0]);
R.check('Jan paid', '100.00 | 100.00 | 0.00 | 0.00 | 0.00 | PAID', row((await st(c))['2027-01-20']));
r = await pay(c, '250.00', '2027-03-01', { statementId: s['2027-02-20'].id }); R.check('over without confirmation refused', 400, r.status); R.log('    ' + code(r));
r = await pay(c, '250.00', '2027-03-01', { statementId: s['2027-02-20'].id, allowExcess: true }); R.check('over without key refused', 400, r.status);
r = await pay(c, '250.00', '2027-03-01', { statementId: s['2027-02-20'].id, allowExcess: true, idempotencyKey: 'key-over-0001' }); R.check('over confirmed', 201, r.status); const overId = r.json.id; await inv(c, 'over');
s = await st(c);
R.check('Feb: 200 paid 250 -> cf 50', '200.00 | 250.00 | 0.00 | 0.00 | 50.00 | PAID', row(s['2027-02-20']));
R.check('Mar settled by credit', '50.00 | 0.00 | 50.00 | 0.00 | 0.00 | PAID', row(s['2027-03-20']));
r = await pay(c, '250.00', '2027-03-01', { statementId: s['2027-02-20'].id, allowExcess: true, idempotencyKey: 'key-over-0001' }); R.check('same key replay: same id', overId, r.json?.id);
r = await pay(c, '251.00', '2027-03-01', { statementId: s['2027-02-20'].id, allowExcess: true, idempotencyKey: 'key-over-0001' }); R.check('same key other amount -> 409', 409, r.status);
await h.ok('DELETE', `/transactions/${overId}`, { reason: 'engano de teste' }); await inv(c, 'cancel over payment');
R.check('after cancelling over payment Mar owes 50', '50.00 | 0.00 | 0.00 | 50.00 | 0.00', row((await st(c))['2027-03-20']).split(' | ').slice(0, 5).join(' | '));
r = await pay(c, '250.00', '2027-03-01', { statementId: s['2027-02-20'].id, allowExcess: true, idempotencyKey: 'key-over-0001' }); R.log('    replay of a cancelled payment key -> ' + code(r));
r = await pay(c, '60.00', '2027-04-01', { statementId: s['2027-03-20'].id, allowExcess: true, idempotencyKey: 'key-over-0002' }); R.check('excess on later statement while older owes refused', 400, r.status); R.log('    ' + code(r));

R.section('double submit');
const d = await h.card('D', 20, 5); await buy(d, '500.00', '2027-01-10');
let rs = await Promise.all(Array.from({ length: 12 }, () => pay(d, '100.00', '2027-02-01', { idempotencyKey: 'key-double-001' })));
R.check('12 concurrent same key: statuses all 201', [201], [...new Set(rs.map((x) => x.status))]);
R.check('12 concurrent same key: one id', 1, new Set(rs.map((x) => x.json.id)).size);
R.check('one payment row', '1', sql(`select count(*) from transactions where "householdId"='${h.hid}' and kind='CARD_PAYMENT' and "cardStatementId" in (select id from card_statements where "cardId"='${d.id}')`)[0][0]);
rs = await Promise.all(Array.from({ length: 12 }, () => pay(d, '400.00', '2027-02-01')));
R.check('12 concurrent FULL payments without key: exactly one accepted', 1, rs.filter((x) => x.status === 201).length); await inv(d, 'concurrency');
const d2 = await h.card('D2', 20, 5); await buy(d2, '500.00', '2027-01-10');
await pay(d2, '100.00', '2027-02-01'); await pay(d2, '100.00', '2027-02-01');
R.check('two identical PARTIAL payments without key are two payments (ADR: key only mandatory for excess)', '300.00 | ', row((await st(d2))['2027-01-20']).split(' | ')[3] + ' | '); await inv(d2, 'double partial');

R.section('advance with nothing owed');
const e = await h.card('E', 20, 5);
r = await pay(e, '40.00', '2027-05-25'); R.check('advance without confirmation refused', 400, r.status);
r = await pay(e, '40.00', '2027-05-25', { allowExcess: true, idempotencyKey: 'key-adv-00001' }); R.check('advance confirmed', 201, r.status);
R.check('placed on last closed cycle (paid 25/05 -> closed 20/05)', ['2027-05-20'], Object.keys(await st(e)));
await buy(e, '100.00', '2027-05-28'); await inv(e, 'advance then purchase');
R.check('June uses the advance', '100.00 | 0.00 | 40.00 | 60.00 | 0.00 | PARTIALLY_PAID', row((await st(e))['2027-06-20']));
await buy(e, '15.00', '2027-05-12', 'compra do ciclo fechado registada depois');
s = await st(e);
R.check('purchase of the closed cycle recorded later is covered by the advance', ['15.00 | 40.00 | 0.00 | 0.00 | 25.00 | PAID', '100.00 | 0.00 | 25.00 | 75.00 | 0.00 | PARTIALLY_PAID'], [row(s['2027-05-20']), row(s['2027-06-20'])]);
const e2 = await h.card('E2', 20, 5);
await pay(e2, '40.00', '2027-05-20', { allowExcess: true, idempotencyKey: 'key-adv-00002' });
R.check('advance ON the closing day goes to the previous closed cycle', ['2027-04-20'], Object.keys(await st(e2)));

R.section('return BEFORE the purchase; return after payment');
const f = await h.card('F', 20, 5);
const ret = (c2, amount, date, key, extra = {}) => h.api.post('/transactions/card-refund', { cardId: c2.id, categoryId: h.incCat, amount, date, description: 'devolucao', idempotencyKey: key, ...extra });
r = await ret(f, '40.00', '2027-03-05', 'key-ret-00001'); R.check('return with no statement yet', 201, r.status); await inv(f, 'return first');
R.check('negative statement', '-40.00 | 0.00 | 0.00 | 0.00 | 40.00', row((await st(f))['2027-03-20']).split(' | ').slice(0, 5).join(' | '));
await buy(f, '100.00', '2027-03-15'); await inv(f, 'then purchase');
R.check('Mar nets to 60', '60.00 | 0.00 | 0.00 | 60.00 | 0.00', row((await st(f))['2027-03-20']).split(' | ').slice(0, 5).join(' | '));
await pay(f, '60.00', '2027-04-01');
await ret(f, '25.00', '2027-03-18', 'key-ret-00002'); await inv(f, 'return after payment same cycle');
R.check('return after full payment -> cf 25', '35.00 | 60.00 | 0.00 | 0.00 | 25.00 | PAID', row((await st(f))['2027-03-20']));
await buy(f, '10.00', '2027-04-10'); await buy(f, '30.00', '2027-05-10'); await inv(f, 'credit forward');
s = await st(f);
R.check('credit consumed oldest first', ['10.00 | 0.00 | 10.00 | 0.00 | 15.00 | PAID', '30.00 | 0.00 | 15.00 | 15.00 | 0.00 | PARTIALLY_PAID'], [row(s['2027-04-20']), row(s['2027-05-20'])]);
R.check('dashboard card shows May as the oldest owing', '2027-05-20', (await h.get('/dashboard/summary')).cards.find((x) => x.id === f.id).currentStatement.closingDate);
r = await ret(f, '40.00', '2027-03-05', 'key-ret-00001'); R.check('refund replay same key', [201, true], [r.status, r.json.replayed]);
r = await ret(f, '41.00', '2027-03-05', 'key-ret-00001'); R.check('refund key reused with other data -> 409', 409, r.status);
rs = await Promise.all(Array.from({ length: 10 }, () => ret(f, '5.00', '2027-05-02', 'key-ret-conc1')));
R.check('10 concurrent refunds same key: one id', [1, [201]], [new Set(rs.map((x) => x.json.id)).size, [...new Set(rs.map((x) => x.status))]]); await inv(f, 'concurrent refund');

R.section('C8 (known limitation, flag only): a later return does not settle an older unpaid statement');
const g = await h.card('G', 20, 5);
await buy(g, '80.00', '2027-01-10'); await ret(g, '80.00', '2027-02-10', 'key-ret-c80001'); await inv(g, 'c8');
s = await st(g);
R.check('Jan still owes 80, Feb carries 80, debt 0', ['80.00', '80.00', '0.000000'], [s['2027-01-20'].outstanding.slice(0, 5), s['2027-02-20'].creditCarriedForward.slice(0, 5), (await h.get('/cards')).find((x) => x.id === g.id).currentDebt]);
r = await pay(g, '80.00', '2027-02-25'); R.log('    paying Jan although debt is zero -> ' + code(r)); await inv(g, 'c8 pay');

R.section('cancel purchases after payment; cancel installments');
const i = await h.card('Inst', 20, 5);
const p1 = await buy(i, '120.00', '2027-01-10');
await pay(i, '120.00', '2027-02-01');
await h.ok('DELETE', `/transactions/${p1.id}`, { reason: 'compra anulada' }); await inv(i, 'cancel paid purchase');
R.check('cancel after payment keeps payment as credit', '0.00 | 120.00 | 0.00 | 0.00 | 120.00 | PAID', row((await st(i))['2027-01-20']));
const plan = await h.post('/transactions/installment-purchase', { cardId: i.id, categoryId: h.expCat, totalAmount: '300.00', installmentCount: 3, currency: 'EUR', purchaseDate: '2027-02-10', description: 'tres vezes' });
await inv(i, 'plan after credit');
s = await st(i);
R.check('plan consumes credit 100 on Feb, 20 on Mar', ['100.000000', '20.000000', '80.000000'], [s['2027-02-20'].creditApplied, s['2027-03-20'].creditApplied, s['2027-03-20'].outstanding]);
const insts = sql(`select i.sequence, t.id from installments i join transactions t on t."installmentId"=i.id where i."planId"='${plan.planId}' order by 1`);
r = await h.api.del(`/transactions/${insts[1][1]}`, { reason: 'anular so a segunda' }); R.log('    cancel a single installment (2/3) -> ' + code(r)); await inv(i, 'cancel installment 2');
R.log('    plan/installments after: ' + JSON.stringify(sql(`select p."isCancelled", string_agg(i.sequence||':'||i.status, ',' order by i.sequence) from installment_plans p join installments i on i."planId"=p.id where p.id='${plan.planId}' group by p.id`)));
for (const x of [insts[0], insts[2]]) await h.ok('DELETE', `/transactions/${x[1]}`, { reason: 'anular o resto' });
await inv(i, 'all installments cancelled');
R.check('all cancelled: debt 0, credit 120', '120.000000', (await h.get('/cards')).find((x) => x.id === i.id).creditBalance);
R.check('calendar shows no installment of the cancelled plan', 0, (await h.get('/calendar?from=2027-02-01&to=2027-06-30')).events.filter((x) => x.source === 'INSTALLMENT' && x.title.startsWith('tres vezes')).length);
r = await h.api.del(`/transactions/${insts[0][1]}`, { reason: 'segunda vez' }); R.check('double cancel refused', 400, r.status);

R.section('archived card');
const j = await h.card('Arq', 20, 5);
const jp = await buy(j, '90.00', '2027-01-10');
await h.post(`/cards/${j.id}/archive`);
const probes = {
  purchaseByCardId: await h.api.post('/transactions/expense', { cardId: j.id, categoryId: h.expCat, amount: '1', currency: 'EUR', date: '2027-01-11', description: 'x' }),
  purchaseByAccountId: await h.api.post('/transactions/expense', { accountId: j.accountId, categoryId: h.expCat, amount: '1', currency: 'EUR', date: '2027-01-11', description: 'x' }),
  installment: await h.api.post('/transactions/installment-purchase', { cardId: j.id, categoryId: h.expCat, totalAmount: '10', installmentCount: 2, currency: 'EUR', purchaseDate: '2027-01-11', description: 'x' }),
  income: await h.api.post('/transactions/income', { accountId: j.accountId, categoryId: h.incCat, amount: '1', currency: 'EUR', date: '2027-01-11', description: 'x' }),
  refund: await ret(j, '10.00', '2027-01-12', 'key-ret-arch01'),
};
for (const [k, v] of Object.entries(probes)) R.check(`archived: ${k} refused`, 400, v.status);
r = await pay(j, '90.00', '2027-02-01'); R.check('archived: payment of debt allowed', 201, r.status);
await h.ok('DELETE', `/transactions/${jp.id}`, { reason: 'anular em arquivado' }); await inv(j, 'archived cancel');
R.log('    archived card still listed: ' + JSON.stringify((await h.get('/cards')).filter((x) => x.id === j.id).map((x) => [x.status, x.currentDebt, x.creditBalance])));

R.section('payment source rules');
const k = await h.card('K', 20, 5); await buy(k, '100.00', '2027-01-10');
const other = await h.card('K-other', 20, 5);
const brl = await h.account('BRL', { currency: 'BRL' });
const benefit = (await h.post('/benefit-cards', { name: 'Refeicao', currency: 'EUR', openingBalance: '500' })).id;
const fakeAsset = await h.api.post('/accounts', { name: 'tipo cartao ativo', kind: 'ASSET', type: 'CREDIT_CARD', currency: 'EUR', openingBalance: '0' });
const loan = await h.account('Emprestimo', { kind: 'LIABILITY', type: 'LOAN', openingBalance: '0' });
for (const [label, from, want] of [['itself', k.accountId, 400], ['another card', other.accountId, 400], ['BRL account', brl, 400], ['benefit card', benefit, 400], ['liability (loan)', loan, 400]]) {
  r = await h.api.post('/transactions/card-payment', { cardId: k.id, fromAccountId: from, amount: '1.00', date: '2027-02-01' });
  R.check(`payment from ${label} refused`, want, r.status);
}
R.log(`    create account kind=ASSET type=CREDIT_CARD (no card) -> ${fakeAsset.status}`);
if (fakeAsset.status === 201) { r = await h.api.post('/transactions/card-payment', { cardId: k.id, fromAccountId: fakeAsset.json.id, amount: '1.00', date: '2027-02-01' }); R.log('    payment from that account -> ' + code(r)); }
for (const bad of ['0', '-5', '1.1234567', '1,5', 'NaN', '']) { r = await pay(k, bad, '2027-02-01'); R.check(`payment amount ${JSON.stringify(bad)} refused`, 400, r.status, true); }
r = await pay(k, '10.00', '2027-02-01', { statementId: (await st(e))['2027-05-20'].id }); R.check('statement of another card refused', 404, r.status);
await inv(k, 'source rules');
const sub = await pay(k, '0.000001', '2027-02-01'); R.log('    payment of 0.000001 EUR -> ' + code(sub) + ' Jan: ' + row((await st(k))['2027-01-20']));

R.section('payment is neither income nor expense; bank and net worth');
const h2 = await household(); const b = await h2.account('B', { openingBalance: '1000' }); const cc = await h2.card('Z', 20, 5);
await h2.post('/transactions/expense', { cardId: cc.id, categoryId: h2.expCat, amount: '300.00', currency: 'EUR', date: '2027-01-10', description: 'x' });
await h2.post('/transactions/card-payment', { cardId: cc.id, fromAccountId: b, amount: '300.00', date: '2027-02-01' });
const feb = await h2.get('/reports/monthly?month=2027-02-01'); const jan = await h2.get('/reports/monthly?month=2027-01-01');
R.check('Feb income/expenses', ['0.000000', '0.000000'], [feb.income, feb.expenses]);
R.check('Jan expenses', '300.000000', jan.expenses);
const nw = await h2.get('/reports/balances?month=2027-02-01'); R.log('    balances Feb: ' + JSON.stringify(nw.byCurrency));
R.check('bank after payment', '700.000000', (await h2.get('/accounts')).find((a) => a.id === b).balance);
R.done();
