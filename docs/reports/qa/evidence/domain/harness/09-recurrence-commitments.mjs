import { household, sql, setClock, recorder } from './lib.mjs';
const R = recorder('09-recurrence-commitments');
const clock = async (h, d) => { setClock(`${d}T12:00:00Z`); await h.relogin(); };
setClock('2027-11-02T12:00:00Z');
async function fresh(today = '2027-11-02') {
  setClock(`${today}T12:00:00Z`); const h = await household(); await h.relogin();
  h.bank = await h.account('Banco');
  h.rule = async (extra) => (await h.post('/recurring', { name: 'Regra', categoryId: h.expCat, accountId: h.bank, expectedAmount: '100.00', currency: 'EUR', frequency: 'MONTHLY', ...extra })).id;
  h.charges = (id) => sql(`select "dueDate", status from expected_charges where "ruleId"='${id}' order by 1`).map((x) => x.join(':'));
  h.cal = async (from, to) => (await h.get(`/calendar?from=${from}&to=${to}`)).events.filter((e) => ['RECURRING', 'BILL', 'MANUAL'].includes(e.source)).map((e) => `${e.source}:${e.date}:${e.status}:${e.outstanding?.slice(0, -4)}`);
  h.up = async () => (await h.get('/dashboard/summary')).upcoming;
  h.committed = async (month) => (await h.get(`/budgets/status?month=${month}-01`)).byCurrency.find((c) => c.currency === 'EUR')?.totals;
  h.chargeId = (id, date) => sql(`select id from expected_charges where "ruleId"='${id}' and "dueDate"='${date}'`)[0]?.[0];
  h.debit = (amount, date) => h.post('/transactions/expense', { accountId: h.bank, categoryId: h.expCat, amount, currency: 'EUR', date, description: `debito ${amount}` });
  return h;
}

R.section('S1: pay November (match), then change the day of month from 25 to 28');
let h = await fresh();
let id = await h.rule({ dayOfMonth: 25, startDate: '2027-11-01' });
let d = await h.debit('100.00', '2027-11-02');
await h.post(`/recurring/charges/${h.chargeId(id, '2027-11-25')}/match`, { transactionId: d.id });
R.check('before edit: November is paid, nothing to pay in 30 days (Dec 25 is outside 02/11+30 = 02/12)', [['RECURRING:2027-11-25:PAID:0.00'], {}], [await h.cal('2027-11-01', '2027-11-30'), (await h.up()).totalByCurrency]);
await h.patch(`/recurring/${id}`, { dayOfMonth: 28 });
R.log('  charges: ' + h.charges(id).join(' '));
R.check('after edit: the paid November charge must not reappear as a commitment', ['RECURRING:2027-11-25:PAID:0.00'], await h.cal('2027-11-01', '2027-11-30'));
R.check('after edit: dashboard has nothing to pay', {}, (await h.up()).totalByCurrency);

R.section('S2: same with a DISMISSED charge');
h = await fresh(); id = await h.rule({ dayOfMonth: 25, startDate: '2027-11-01' });
await h.post(`/recurring/charges/${h.chargeId(id, '2027-11-25')}/dismiss`, { reason: 'nao vai chegar' });
await h.patch(`/recurring/${id}`, { dayOfMonth: 28 });
R.check('discarded November must not come back as forecast', ['RECURRING:2027-11-25:CANCELLED:100.00'], await h.cal('2027-11-01', '2027-11-30'));
R.check('dashboard has nothing to pay', {}, (await h.up()).totalByCurrency);

R.section('S3: pause after the due date passed (unpaid, checks not run yet), then reactivate');
h = await fresh(); id = await h.rule({ dayOfMonth: 5, startDate: '2027-11-01' });
await clock(h, '2027-11-20');
R.check('Nov 05 unpaid shows overdue', ['RECURRING:2027-11-05:OVERDUE:100.00'], await h.cal('2027-11-01', '2027-11-30'));
await h.patch(`/recurring/${id}`, { isActive: false });
R.log('  charges after pause: ' + h.charges(id).join(' '));
R.check('pausing keeps the unpaid, already due November charge', ['RECURRING:2027-11-05:OVERDUE:100.00'], await h.cal('2027-11-01', '2027-11-30'));
await h.patch(`/recurring/${id}`, { isActive: true });
R.check('after reactivation November is still owed', ['RECURRING:2027-11-05:OVERDUE:100.00'], await h.cal('2027-11-01', '2027-11-30'));
R.log('  audit trail of the rule: ' + sql(`select action from audit_events where "entityId"='${id}' order by "occurredAt"`).join(', '));

R.section('S3b: same pause, but after "run checks" had flagged it MISSING');
h = await fresh(); id = await h.rule({ dayOfMonth: 5, startDate: '2027-11-01' });
await clock(h, '2027-11-20'); await h.post('/inbox/run-checks');
await h.patch(`/recurring/${id}`, { isActive: false });
R.check('MISSING charge survives pause', ['RECURRING:2027-11-05:OVERDUE:100.00'], await h.cal('2027-11-01', '2027-11-30'));

R.section('S4: day of month moved to a day already past this month (today 10/11, 25 -> 5)');
h = await fresh('2027-11-10'); id = await h.rule({ dayOfMonth: 25, startDate: '2027-11-01' });
R.check('before: November pending in dashboard', { EUR: '100.000000' }, (await h.up()).totalByCurrency);
await h.patch(`/recurring/${id}`, { dayOfMonth: 5 });
R.log('  charges: ' + h.charges(id).slice(0, 3).join(' '));
R.log('  calendar Nov: ' + JSON.stringify(await h.cal('2027-11-01', '2027-11-30')) + '  dashboard: ' + JSON.stringify((await h.up()).items.map((i) => i.dueDate)));
R.check('November commitment does not silently disappear', 1, (await h.cal('2027-11-01', '2027-11-30')).length);

R.section('S4b: amount change on the due day keeps one charge');
h = await fresh('2027-11-25'); id = await h.rule({ dayOfMonth: 25, startDate: '2027-11-01' });
await h.patch(`/recurring/${id}`, { expectedAmount: '120.00' });
R.check('today charge updated', ['RECURRING:2027-11-25:FORECAST:120.00'], await h.cal('2027-11-01', '2027-11-30'));

R.section('S5: contract bill paid by a linked debit while the recurrence charge stays open');
h = await fresh();
const prov = (await h.post('/providers', { name: 'ISP' })).id;
const contract = (await h.post('/contracts', { providerId: prov, name: 'Fibra', currency: 'EUR', startDate: '2027-01-01', contractedAmount: '100.00', priceType: 'FIXED' })).id;
id = await h.rule({ name: 'Fibra', contractId: contract, dayOfMonth: 10, startDate: '2027-11-01' });
await h.ok('PUT', '/budgets/limits', { month: '2027-11-01', categoryId: h.expCat, currency: 'EUR', plannedAmount: '150.00' });
const bill = await h.post('/bills', { providerId: prov, contractId: contract, periodStart: '2027-10-01', periodEnd: '2027-10-31', issueDate: '2027-11-01', dueDate: '2027-11-10', totalAmount: '100.00', currency: 'EUR' });
d = await h.debit('100.00', '2027-11-02');
await h.post(`/bills/${bill.id}/payments`, { transactionId: d.id });
R.check('calendar shows only the paid bill', ['BILL:2027-11-10:PAID:0.00'], await h.cal('2027-11-01', '2027-11-30'));
R.check('dashboard: nothing to pay', {}, (await h.up()).totalByCurrency);
let t = await h.committed('2027-11');
R.check('budget: paid bill is not "committed" again (committed, spent)', ['0.000000', '100.000000'], [t.committed, t.spent]);
R.log(`  budget line: ${JSON.stringify((await h.get('/budgets/status?month=2027-11-01')).byCurrency[0].lines[0])}`);
await clock(h, '2027-11-25');
const run = await h.post('/inbox/run-checks');
const inbox = (await h.get('/inbox')).map((i) => `${i.kind}: ${i.title}`);
R.log(`  run-checks ${JSON.stringify(run)}; inbox: ${JSON.stringify(inbox)}`);
R.check('no "charge did not arrive" alert for a period whose bill is paid', 0, inbox.filter((x) => x.startsWith('MISSING_CHARGE')).length);

R.section('S5b: charge matched AND bill linked to the same debit');
h = await fresh(); const p2 = (await h.post('/providers', { name: 'ISP' })).id;
const c2 = (await h.post('/contracts', { providerId: p2, name: 'Fibra', currency: 'EUR', startDate: '2027-01-01', contractedAmount: '100.00' })).id;
id = await h.rule({ contractId: c2, dayOfMonth: 10, startDate: '2027-11-01' });
const b2 = await h.post('/bills', { providerId: p2, contractId: c2, periodStart: '2027-10-01', periodEnd: '2027-10-31', issueDate: '2027-11-01', dueDate: '2027-11-10', totalAmount: '100.00', currency: 'EUR' });
d = await h.debit('100.00', '2027-11-02'); await h.post(`/bills/${b2.id}/payments`, { transactionId: d.id });
await h.post(`/recurring/charges/${h.chargeId(id, '2027-11-10')}/match`, { transactionId: d.id });
R.check('only the bill, paid', ['BILL:2027-11-10:PAID:0.00'], await h.cal('2027-11-01', '2027-11-30'));

R.section('S6: cancelling the paying movement re-opens the commitment');
await h.ok('DELETE', `/transactions/${d.id}`, { reason: 'anulado' });
R.check('bill unpaid again, charge expected again', [['BILL:2027-11-10:CONFIRMED:100.00'], 'EXPECTED'], [await h.cal('2027-11-01', '2027-11-30'), sql(`select status from expected_charges where id='${h.chargeId(id, '2027-11-10')}'`)[0][0]]);

R.section('S7: D17 dismiss: validations, audit, alert, no regeneration, race with payment');
h = await fresh(); id = await h.rule({ dayOfMonth: 5, startDate: '2027-11-01' });
await clock(h, '2027-11-20'); await h.post('/inbox/run-checks');
const ch = h.chargeId(id, '2027-11-05');
for (const reason of ['', '  ', 'ab', '     ']) R.check(`reason ${JSON.stringify(reason)} refused`, 400, (await h.api.post(`/recurring/charges/${ch}/dismiss`, { reason })).status);
let r = await h.api.post(`/recurring/charges/${ch}/dismiss`, { reason: 'x    ' }); R.log(`  reason "x" padded with spaces (1 real char): ${r.status}`);
if (r.status >= 300) r = await h.api.post(`/recurring/charges/${ch}/dismiss`, { reason: 'fornecedor cancelou' });
R.check('alert closed with reason', true, sql(`select status||'|'||resolution from review_items where "subjectId"='${ch}'`)[0][0].startsWith('RESOLVED|Cobrança descartada'));
R.check('who/when/why stored + audit', [true, '1'], [sql(`select ("dismissedAt" is not null and "dismissedById" is not null and "dismissReason" is not null) from expected_charges where id='${ch}'`)[0][0] === 't', sql(`select count(*) from audit_events where "entityId"='${ch}' and action='recurring.charge_dismissed'`)[0][0]]);
await h.post(`/recurring/${id}/generate`); await h.patch(`/recurring/${id}`, { isActive: false }); await h.patch(`/recurring/${id}`, { isActive: true }); await h.post('/inbox/run-checks');
R.check('not regenerated after generate/pause/reactivate/checks', ['2027-11-05:DISMISSED'], h.charges(id).filter((c) => c.startsWith('2027-11')));
R.check('no transaction created by dismissing', '0', sql(`select count(*) from transactions where "householdId"='${h.hid}'`)[0][0]);
d = await h.debit('100.00', '2027-11-20');
R.check('dismissed charge cannot be matched', 409, (await h.api.post(`/recurring/charges/${ch}/match`, { transactionId: d.id })).status);
let wins = { match: 0, dismiss: 0, both: 0, none: 0 };
for (let i = 0; i < 12; i++) {
  const next = h.charges(id).filter((c) => c.endsWith(':EXPECTED'))[0].split(':')[0];
  const cid = h.chargeId(id, next); const tx = await h.debit('100.00', '2027-11-20');
  const [m, x] = await Promise.all([h.api.post(`/recurring/charges/${cid}/match`, { transactionId: tx.id }), h.api.post(`/recurring/charges/${cid}/dismiss`, { reason: 'corrida' })]);
  const ok = [m.status < 300, x.status < 300];
  wins[ok[0] && ok[1] ? 'both' : ok[0] ? 'match' : ok[1] ? 'dismiss' : 'none']++;
  await h.post(`/recurring/${id}/generate`);
  if (!h.charges(id).some((c) => c.endsWith(':EXPECTED'))) break;
}
R.check('match vs dismiss race: never both', 0, wins.both); R.log('  ' + JSON.stringify(wins));

R.section('S8: D14 dashboard "next 30 days" equals calendar (bills, manual, recurrences, statements, installments)');
h = await fresh();
const p3 = (await h.post('/providers', { name: 'EDP' })).id;
const card = await h.card('V', 20, 5);
id = await h.rule({ dayOfMonth: 15, startDate: '2027-11-01' });
await h.post('/calendar/events', { title: 'IMI', startDate: '2027-11-30', amount: '210.55', currency: 'EUR' });
await h.post('/calendar/events', { title: 'sem valor', startDate: '2027-11-28' });
await h.post('/bills', { providerId: p3, periodStart: '2027-10-01', periodEnd: '2027-10-31', issueDate: '2027-11-01', dueDate: '2027-11-18', totalAmount: '61.20', currency: 'EUR' });
const paid = await h.post('/bills', { providerId: p3, periodStart: '2027-09-01', periodEnd: '2027-09-30', issueDate: '2027-10-01', dueDate: '2027-11-19', totalAmount: '44.00', currency: 'EUR' });
await h.post(`/bills/${paid.id}/payments`, { transactionId: (await h.debit('44.00', '2027-11-01')).id });
await h.post('/transactions/installment-purchase', { cardId: card.id, categoryId: h.expCat, totalAmount: '300.00', installmentCount: 3, currency: 'EUR', purchaseDate: '2027-11-02', description: 'tv' });
const up = await h.up();
// by hand: window 02/11..02/12 : rec 100 (15/11) + IMI 210.55 + bill 61.20 + statement (closing 20/11, due 05/12 -> OUTSIDE)
R.check('dashboard total = 100 + 210.55 + 61.20', '371.750000', up.totalByCurrency.EUR);
const calev = (await h.get('/calendar?from=2027-11-02&to=2027-12-02')).events.filter((e) => e.direction === 'OUT' && !['PAID', 'CANCELLED', 'INFO'].includes(e.status));
R.check('same items as calendar', calev.map((e) => `${e.title}|${e.date}|${e.outstanding}`), up.items.map((i) => `${i.label}|${i.dueDate}|${i.amount}`));
R.check('item without amount counted apart', 1, up.withoutAmount);
await clock(h, '2027-11-06');
const up2 = await h.up();
R.check('on 06/11 the card statement due 05/12 enters: +100 (installment inside not double counted)', '471.750000', up2.totalByCurrency.EUR);
setClock('');
R.done();
