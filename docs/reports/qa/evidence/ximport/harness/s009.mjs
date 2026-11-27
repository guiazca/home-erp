// IMP-009: bank row (as expense) and card row (as payment) confirmed at the same time.
import { cardWorld, CARD_FILE, balance, stm, must } from './cardlib.mjs';
import { log } from './lib.mjs';
const BANK = 'Date;Description;Amount\n2026-10-28;DEBITO CARTAO QA;-100.00\n';
const N = Number(process.env.RUNS ?? 20);
for (const delay of [0, 0, 10]) {
  let twice = 0; const kinds = {};
  for (let i = 0; i < N; i++) {
    const w = await cardWorld('i009', { purchase: '250.00' });
    const sid = (await w.statements()).find((s) => Number(s.outstanding) > 0).id;
    const pb = await w.preview(BANK, w.bank); const pc = await w.preview(CARD_FILE, w.cardAcc);
    const a = w.confirm(pb.batchId, [{ recordId: pb.records[0].id, categoryId: w.exp }]);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const b = w.confirm(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }]);
    const rs = await Promise.all([a, b]);
    const bal = balance(w.bank)[0];
    kinds[bal] = (kinds[bal] ?? 0) + 1;
    if (bal === '-200.00') twice++;
    if (rs.some((r) => r.status >= 500)) log('5xx', rs.map((r) => r.status));
  }
  log(`delay=${delay}ms: money left twice ${twice}/${N}; bank balances`, kinds);
}
// sequential controls, both orders
for (const order of ['bank-first', 'card-first']) {
  const w = await cardWorld('i009s', { purchase: '250.00' });
  const sid = (await w.statements()).find((s) => Number(s.outstanding) > 0).id;
  const pb = await w.preview(BANK, w.bank); const pc = await w.preview(CARD_FILE, w.cardAcc);
  const steps = [() => w.confirm(pb.batchId, [{ recordId: pb.records[0].id, categoryId: w.exp }]), () => w.confirm(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }])];
  if (order === 'card-first') steps.reverse();
  const r1 = await steps[0](); const r2 = await steps[1]();
  log('sequential', order, r1.json, r2.json, balance(w.bank));
}
process.exit(0);
