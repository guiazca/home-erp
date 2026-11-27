// CON-001: a decision about money returned on a bill, recorded while that money is being taken back (unlink refund /
// cancel the credit / unlink the payment), stays ACTIVE although nothing was returned. usage: node CON-001.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const h = await household(); const c = h.c; const accountId = await h.account();
const ROUNDS = 12; const out = [];
for (const [mode, kind] of [['unlink', 'REDUCTION'], ['unlink', 'REOPENED'], ['cancel-credit', 'REDUCTION'], ['cancel-credit', 'REOPENED'], ['unlink-payment', 'REDUCTION'], ['unlink-payment', 'REOPENED']]) {
  let bad = 0; let sample;
  for (let r = 0; r < ROUNDS; r++) {
    const providerId = must(await c.post('/providers', { name: uniq('Fornecedor') }), 'provider').id;
    const bill = must(await c.post('/bills', { providerId, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '50.00', currency: 'EUR' }), 'bill').id;
    const debit = must(await c.post('/transactions/expense', { accountId, categoryId: h.expenseCat, amount: '50.00', currency: 'EUR', date: '2026-11-10', description: uniq('debito') }), 'debit').id;
    must(await c.post(`/bills/${bill}/payments`, { transactionId: debit }), 'allocate');
    const credit = must(await c.post('/transactions/income', { accountId, categoryId: h.incomeCat, amount: '20.00', currency: 'EUR', date: '2026-11-12', description: uniq('credito') }), 'credit').id;
    const link = must(await c.post('/refunds/links', { creditTransactionId: credit, allocations: [{ expenseTransactionId: debit, amount: '20.00' }] }), 'link').linkIds[0];
    const [a, b] = await Promise.all([
      c.post(`/bills/${bill}/adjustments`, { kind, amount: '20.00' }),
      mode === 'unlink' ? c.post(`/refunds/links/${link}/unlink`, { reason: 'ligacao errada' })
        : mode === 'cancel-credit' ? c.del(`/transactions/${credit}`, { reason: 'credito errado' })
          : c.del(`/bills/${bill}/payments/${debit}`),
    ]);
    const s = must(await c.get(`/bills/${bill}/settlement`), 'settlement');
    const active = s.adjustments.filter((x) => !x.revokedAt).length;
    // Nothing is returned any more, so no decision about returned money may stay active.
    if (active > 0) { bad++; sample ??= { statuses: [a.status, b.status], billTotal: s.billTotal, billed: s.billed, paid: s.paid, outstanding: s.outstanding, reduced: s.reduced, reopened: s.reopened }; }
  }
  out.push({ mode, kind, corrupted: `${bad}/${ROUNDS}`, sample });
}
verdict(out.some((o) => !o.corrupted.startsWith('0/')), JSON.stringify(out));
