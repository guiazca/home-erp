// CON-015: the same movement matched to two expected charges at the same time: both succeed, one charge stays "paid"
// with no movement behind it, even after the movement is cancelled. HTTP only. usage: node CON-015.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const h = await household(); const c = h.c; const accountId = await h.account(); let bad = 0; let sample; const ROUNDS = 8;
const listed = async (ruleId) => must(await c.get('/recurring'), 'list').find((r) => r.id === ruleId).nextCharges.map((x) => x.id);
for (let r = 0; r < ROUNDS; r++) {
  const rules = [];
  for (const name of ['Agua', 'Luz']) rules.push(must(await c.post('/recurring', { name: uniq(name), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01', expectedAmount: '10.00' }), 'rule').id);
  const charges = [(await listed(rules[0]))[0], (await listed(rules[1]))[0]];
  const tx = must(await c.post('/transactions/expense', { accountId, categoryId: h.expenseCat, amount: '10.00', currency: 'EUR', date: '2026-11-26', description: uniq('pagamento') }), 'tx').id;
  const rs = await Promise.all(charges.map((id) => c.post(`/recurring/charges/${id}/match`, { transactionId: tx })));
  must(await c.del(`/transactions/${tx}`, { reason: 'sintetico' }), 'cancel');
  // After cancelling the only payment, both charges must be open again.
  const open = [(await listed(rules[0])).includes(charges[0]), (await listed(rules[1])).includes(charges[1])];
  if (rs.every((x) => x.status < 300) && open.includes(false)) {
    bad++; const orphan = charges[open.indexOf(false)];
    // Is there any way out through the API? Dismiss it, or match another movement to it.
    const dismiss = await c.post(`/recurring/charges/${orphan}/dismiss`, { reason: 'tentativa de recuperar' });
    const other = must(await c.post('/transactions/expense', { accountId, categoryId: h.expenseCat, amount: '10.00', currency: 'EUR', date: '2026-11-26', description: uniq('outro') }), 'other').id;
    const again = await c.post(`/recurring/charges/${orphan}/match`, { transactionId: other });
    sample = { statuses: rs.map((x) => x.status), openAgainAfterCancellingThePayment: open, recoveryAttempts: { dismiss: `${dismiss.status} ${dismiss.json?.detail ?? ''}`, matchAgain: `${again.status} ${again.json?.detail ?? ''}` } };
  }
}
// Variant B: match while the same movement is being cancelled.
let badCancel = 0;
for (let r = 0; r < ROUNDS; r++) {
  const rule = must(await c.post('/recurring', { name: uniq('Gas'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01', expectedAmount: '10.00' }), 'rule').id;
  const charge = (await listed(rule))[0];
  const tx = must(await c.post('/transactions/expense', { accountId, categoryId: h.expenseCat, amount: '10.00', currency: 'EUR', date: '2026-11-26', description: uniq('pagamento') }), 'tx').id;
  const [m, x] = await Promise.all([c.post(`/recurring/charges/${charge}/match`, { transactionId: tx }), new Promise((res) => setTimeout(res, r % 4 * 3)).then(() => c.del(`/transactions/${tx}`, { reason: 'sintetico' }))]);
  if (m.status < 300 && x.status < 300 && !(await listed(rule)).includes(charge)) badCancel++;
}
const rules = must(await c.post('/recurring', { name: uniq('ctl'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01' }), 'ctl').id;
const ids = await listed(rules);
const tx = must(await c.post('/transactions/expense', { accountId, categoryId: h.expenseCat, amount: '10.00', currency: 'EUR', date: '2026-11-26', description: uniq('controlo') }), 'tx').id;
must(await c.post(`/recurring/charges/${ids[0]}/match`, { transactionId: tx }), 'm1');
const seq = await c.post(`/recurring/charges/${ids[1]}/match`, { transactionId: tx });
verdict(bad + badCancel > 0, `match+match: ${bad}/${ROUNDS} rounds left a charge "paid" without payment; match+cancel: ${badCancel}/${ROUNDS}; ${JSON.stringify(sample)}; sequential control: ${seq.status} ${seq.json?.detail ?? ''}`);
