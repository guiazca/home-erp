import { household, cardInvariants, sql, recorder } from './lib.mjs';
const R = recorder('02-date-inputs');
const h = await household();
const card = await h.card('fecho20', 20, 5);
const bank = await h.account('Banco');
const stmt = (id) => sql(`select t.date, s."closingDate", s."periodStart", s."periodEnd" from transactions t left join card_statements s on s.id=t."cardStatementId" where t.id='${id}'`)[0];
R.section('POST /transactions/expense on card, closing day 20: same civil day sent in different ISO 8601 forms');
for (const date of ['2027-03-20', '2027-03-20T00:00:00Z', '2027-03-20T00:00:00.001Z', '2027-03-20T10:30:00Z', '2027-03-20T23:30:00-03:00', '2027-03-20T00:30:00+01:00', '2027-02-30', '2027-02-31', '2027-04-31', '2027-13-01', '2027-W12', '2027-079', '20270320', '+275760-09-13']) {
  const r = await h.api.post('/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount: '10.00', currency: 'EUR', date, description: date });
  if (r.status >= 300) { R.log(`  ${JSON.stringify(date)} -> HTTP ${r.status} ${JSON.stringify(r.json?.detail ?? r.json?.message)?.slice(0, 140)}`); continue; }
  const [d, c, ps, pe] = stmt(r.json.id);
  R.log(`  ${JSON.stringify(date)} -> HTTP ${r.status} stored date=${d} statement closing=${c} period ${ps}..${pe} ${d >= ps && d <= pe ? '' : '  <-- STORED DATE OUTSIDE ITS STATEMENT PERIOD'}`);
}
R.section('non-card routes with an invalid civil date');
for (const [path, body] of [
  ['/transactions/expense', { accountId: bank, categoryId: h.expCat, amount: '1', currency: 'EUR', date: '2027-02-30', description: 'x' }],
  ['/transactions/income', { accountId: bank, categoryId: h.incCat, amount: '1', currency: 'EUR', date: '2027-02-31', description: 'x' }],
  ['/transactions/installment-purchase', { cardId: card.id, categoryId: h.expCat, totalAmount: '10', installmentCount: 2, currency: 'EUR', purchaseDate: '2027-02-30', description: 'x' }],
]) {
  const r = await h.api.post(path, body);
  let extra = r.json?.detail ?? '';
  if (r.status < 300 && r.json.id) extra = 'stored date ' + stmt(r.json.id)[0];
  if (r.status < 300 && r.json.planId) extra = 'plan purchaseDate ' + sql(`select "purchaseDate" from installment_plans where id='${r.json.planId}'`)[0][0];
  R.log(`  ${path} ${body.date ?? body.purchaseDate} -> HTTP ${r.status} ${extra}`);
}
R.log('  invariants after: ' + JSON.stringify(await cardInvariants(h, card)));
R.done();
