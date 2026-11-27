// K2 (XCI-009): run-checks concurrent with dismissing or paying a charge puts the settled charge back to MISSING.
// usage: node K2.mjs <apiBaseUrl>   (fresh empty database)
// REQUIRES psql access to my throwaway database (lib/h.mjs sql()): the ONLY write is moving one expected charge per rule
// into the past, i.e. the state the API reaches by itself once time passes (the API only creates future due dates).
import { hardTimeout, base, must, setup, bankAccount, out, sql, finish } from '../lib/h.mjs';
hardTimeout(150_000);
const { c, expense } = await setup(base(), 'k2');
const acc = await bankAccount(c, 'Banco', 'EUR', '100000.00');
let seq = 0;
/** n rules, each with exactly one overdue EXPECTED charge. Returns [{chargeId, txId}] in the table's scan order. */
async function overdue(n, withPayment) {
  const ids = [];
  for (let i = 0; i < n; i++) {
    const rule = must(await c.post('/recurring', { name: `R${++seq}`, categoryId: expense, accountId: acc, expectedAmount: '30.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 28, startDate: '2026-11-28', toleranceDays: 0 }));
    const chargeId = sql(`with t as (select id from expected_charges where "ruleId"='${rule.id}' order by "dueDate" limit 1) update expected_charges set "dueDate"='2026-10-28' where id in (select id from t) returning id`).split('\n')[0];
    let txId = null;
    if (withPayment) txId = must(await c.post('/transactions/expense', { accountId: acc, categoryId: expense, amount: '30.00', currency: 'EUR', date: '2026-10-28', description: `Pagamento R${seq}` })).id;
    ids.push({ chargeId, txId });
  }
  return ids;
}
const act = (kind, t) => kind === 'dismiss'
  ? c.post(`/recurring/charges/${t.chargeId}/dismiss`, { reason: 'Nao vai chegar (sintetico)' })
  : c.post(`/recurring/charges/${t.chargeId}/match`, { transactionId: t.txId });
function inspect(acked) {
  if (!acked.length) return { reverted: 0 };
  const list = acked.map((t) => `'${t.chargeId}'`).join(',');
  const [reverted, revertedWithDismissStamp, revertedWithPayment, openAlerts] = sql(`select
    count(*) filter (where e.status='MISSING'),
    count(*) filter (where e.status='MISSING' and e."dismissedAt" is not null),
    count(*) filter (where e.status='MISSING' and t.id is not null),
    (select count(*) from review_items r join expected_charges x on x.id=r."subjectId" where r.kind='MISSING_CHARGE' and r.status='OPEN' and x.id in (${list}))
    from expected_charges e left join transactions t on t."expectedChargeId"=e.id where e.id in (${list})`).split('|').map(Number);
  return { reverted, revertedWithDismissStamp, revertedWithPayment, openMissingAlerts: openAlerts };
}
async function race(kind, size, targets) {
  const ids = await overdue(size, kind === 'match');
  const chosen = ids.slice(-targets); // processed last by the check
  const checks = c.post('/inbox/run-checks');
  const rs = await Promise.all(chosen.map((t) => act(kind, t)));
  must(await checks);
  const acked = chosen.filter((_, i) => rs[i].status === 201 || rs[i].status === 200);
  return { sent: chosen.length, acknowledged: acked.length, statuses: [...new Set(rs.map((r) => r.status))], ...inspect(acked), acked };
}
let total = 0; let sample;
for (const kind of ['dismiss', 'match']) {
  const { acked, ...res } = await race(kind, 40, 10);
  total += res.reverted;
  out(`${kind}: 40 overdue charges, 10 requests during run-checks`, res);
  if (kind === 'match' && res.reverted) sample = acked;
}
// Small households: 1 and 3 overdue charges, request and check fired together.
for (const kind of ['dismiss', 'match']) {
  for (const size of [1, 3]) {
    let hit = 0; const trials = 15;
    for (let i = 0; i < trials; i++) {
      const r = await race(kind, size, 1);
      if (r.reverted) hit++;
      total += r.reverted;
      must(await c.post('/inbox/run-checks')); // drain what is left before the next trial
    }
    out(`${kind}: ${size} overdue charge(s), fired together, trials that reverted the settled charge`, `${hit} of ${trials}`);
  }
}
// CONTROL: sequential order never reverts (check first then act; act first then check).
for (const kind of ['dismiss', 'match']) {
  const a = await overdue(3, kind === 'match'); must(await c.post('/inbox/run-checks')); for (const t of a) must(await act(kind, t)); must(await c.post('/inbox/run-checks'));
  const b = await overdue(3, kind === 'match'); for (const t of b) must(await act(kind, t)); must(await c.post('/inbox/run-checks'));
  out(`CONTROL sequential ${kind}`, inspect([...a, ...b]));
}
// What the user can do with a paid charge that came back as MISSING.
if (sample) {
  const bad = sample.find((t) => sql(`select status from expected_charges where id='${t.chargeId}'`) === 'MISSING');
  if (bad) {
    const cal = must(await c.get('/calendar?from=2026-10-01&to=2026-10-31')).events.filter((e) => e.expectedChargeId === bad.chargeId);
    out('calendar entry of the PAID charge (status, amount still outstanding)', cal.map((e) => [e.date, e.status, e.outstanding]));
    const other = must(await c.post('/transactions/expense', { accountId: acc, categoryId: expense, amount: '30.00', currency: 'EUR', date: '2026-10-28', description: 'Outro pagamento' })).id;
    const again = await c.post(`/recurring/charges/${bad.chargeId}/match`, { transactionId: bad.txId });
    const second = await c.post(`/recurring/charges/${bad.chargeId}/match`, { transactionId: other });
    out('recovery: match same payment again / match another', [[again.status, again.json?.detail], [second.status, second.json?.detail]]);
    const cancel = await c.del(`/transactions/${bad.txId}`, { reason: 'Recuperar estado' });
    out('recovery: cancel the payment', cancel.status);
    const state = () => sql(`select e.status, coalesce(t.id::text,'none') from expected_charges e left join transactions t on t."expectedChargeId"=e.id where e.id='${bad.chargeId}'`).replace(bad.txId, 'the-cancelled-payment');
    out('state after cancel (status|linked transaction)', state());
    const third = await c.post(`/recurring/charges/${bad.chargeId}/match`, { transactionId: other });
    out('recovery after cancel: match the other payment', [third.status, third.json?.detail ?? third.json]);
    out('final state', state().split('|')[0]);
  }
}
// Related: two run-checks at once.
const dd = await overdue(10, false);
await Promise.all([c.post('/inbox/run-checks'), c.post('/inbox/run-checks')]);
out('EXTRA two simultaneous run-checks, MISSING_CHARGE alerts for 10 charges', Number(sql(`select count(*) from review_items where kind='MISSING_CHARGE' and "subjectId" in (${dd.map((t) => `'${t.chargeId}'`).join(',')})`)));
finish(total > 0, `${total} acknowledged dismiss/match requests ended as MISSING`);
