import { household, setClock, cardInvariants, snapshot, recorder } from './lib.mjs';
const R = recorder('12-statement-status');
setClock('2027-03-02T12:00:00Z');
const h = await household(); await h.relogin();
const bank = await h.account('B');
const c = await h.card('S', 20, 5);
const buy = (amount, date) => h.post('/transactions/expense', { cardId: c.id, categoryId: h.expCat, amount, currency: 'EUR', date, description: 'x' });
await buy('100.00', '2027-01-10');           // closed 20/01, due 05/02, never paid
await buy('50.00', '2027-03-01');            // open cycle, closes 20/03
const p = await h.post('/transactions/card-payment', { cardId: c.id, fromAccountId: bank, amount: '10.00', date: '2027-03-01', statementId: (await h.get(`/cards/${c.id}/statements`)).find((s) => s.closingDate === '2027-03-20').id });
await h.ok('DELETE', `/transactions/${p.id}`, { reason: 'anular pagamento' });
(await snapshot(h, c)).forEach((l) => R.log('  today 2027-03-02: ' + l));
const sts = Object.fromEntries((await h.get(`/cards/${c.id}/statements`)).map((s) => [s.closingDate, s.status]));
R.check('open cycle (closes 20/03) must not be reported CLOSED after cancelling a payment', 'OPEN', sts['2027-03-20']);
R.log(`  statement closed on 20/01 and overdue since 06/02 reports status ${sts['2027-01-20']}`);
const cal = (await h.get('/calendar?from=2027-02-01&to=2027-04-30&source=CARD_STATEMENT')).events.map((e) => `${e.date}:${e.status}:${e.outstanding}`);
R.log('  calendar: ' + cal.join(' '));
R.check('calendar: January statement overdue, March forecast', ['2027-02-05:OVERDUE:100.000000', '2027-04-05:FORECAST:50.000000'], cal);
R.section('due-day boundary of a card statement');
for (const [d, want] of [['2027-02-05', 'CONFIRMED'], ['2027-02-06', 'OVERDUE']]) {
  setClock(`${d}T12:00:00Z`); await h.relogin();
  R.check(`on ${d} January statement is ${want}`, want, (await h.get('/calendar?from=2027-02-05&to=2027-02-05&source=CARD_STATEMENT')).events[0].status);
}
R.section('missing-charge tolerance boundary (due 10/04 + 5 days)');
const rule = await h.post('/recurring', { name: 'r', categoryId: h.expCat, expectedAmount: '5.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 10, startDate: '2027-04-01', toleranceDays: 5 });
for (const [d, want] of [['2027-04-15', 0], ['2027-04-16', 1], ['2027-04-17', 0]]) {
  setClock(`${d}T12:00:00Z`); await h.relogin();
  R.check(`run-checks on ${d}: newly missing`, want, (await h.post('/inbox/run-checks')).missingCharges);
}
setClock('');
R.check('invariants', [], await cardInvariants(h, c));
R.done();
