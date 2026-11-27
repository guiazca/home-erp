// IMP-008: card-payment import path ignores "already imported".
import { cardWorld, CARD_FILE, CARD_FILE_OVERLAP, stm, balance, ledger, must } from './cardlib.mjs';
import { log, short } from './lib.mjs';
{
  const w = await cardWorld('i008');
  const p = await w.preview(CARD_FILE, w.cardAcc);
  const sid = (await w.statements()).find((s) => Number(s.outstanding) > 0).id;
  log('first', must(await w.confirm(p.batchId, [{ recordId: p.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }])));
  log('statements', stm(await w.statements()), 'bank', balance(w.bank), 'card', balance(w.cardAcc));
  const p2 = await w.preview(CARD_FILE_OVERLAP, w.cardAcc);
  log('overlap preview', p2.records.map((r) => ({ v: r.verdict, why: r.duplicateReason, cardCredit: r.cardCredit })));
  // exactly what the screen sends: no separateMovement unless the checkbox is ticked
  const noExcess = await w.confirm(p2.batchId, [{ recordId: p2.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }]);
  log('second, same (now paid) statement, no excess', noExcess.status, noExcess.json);
  const adv = must(await w.confirm(p2.batchId, [{ recordId: p2.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, allowExcess: true }]));
  log('second, ADVANCE + allowExcess, no separateMovement', adv, 'payments', w.payments(), 'bank', balance(w.bank));
}
{
  // Debt larger than the payment: nothing but statement choice is needed.
  const w = await cardWorld('i008b', { purchase: '250.00' });
  const sid = (await w.statements()).find((s) => Number(s.outstanding) > 0).id;
  const sel = (p) => [{ recordId: p.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }];
  const p = await w.preview(CARD_FILE, w.cardAcc); must(await w.confirm(p.batchId, sel(p)));
  const p2 = await w.preview(CARD_FILE_OVERLAP, w.cardAcc);
  log('partial debt, second', must(await w.confirm(p2.batchId, sel(p2))), 'payments', w.payments(), 'bank', balance(w.bank), stm(await w.statements()));
}
// parallel two tabs, 10 runs
let dup = 0; const outcomes = [];
for (let i = 0; i < 10; i++) {
  const w = await cardWorld('i008p', { purchase: '250.00' });
  const sid = (await w.statements()).find((s) => Number(s.outstanding) > 0).id;
  const a = await w.preview(CARD_FILE, w.cardAcc); const b = await w.preview(CARD_FILE, w.cardAcc);
  const rs = await Promise.all([a, b].map((p) => w.confirm(p.batchId, [{ recordId: p.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }])));
  const n = Number(w.payments()[0]); if (n === 2) dup++;
  outcomes.push(rs.map((r) => `${r.status}:${r.json.imported}/${r.json.skipped}/${r.json.errors?.length}`).join(' '));
}
log('parallel two previews: duplicated', dup, 'of 10', outcomes);
// control: same two-tabs on a BANK expense line must NOT duplicate
let bankDup = 0;
for (let i = 0; i < 10; i++) {
  const w = await cardWorld('i008c', { purchase: null });
  const f = 'Date;Description;Amount\n2026-10-28;DESPESA QA;-100.00\n';
  const a = await w.preview(f, w.bank); const b = await w.preview(f, w.bank);
  await Promise.all([a, b].map((p) => w.confirm(p.batchId, [{ recordId: p.records[0].id, categoryId: w.exp }])));
  if (ledger(w.bank).length === 2) bankDup++;
}
log('control bank expense two tabs: duplicated', bankDup, 'of 10');
process.exit(0);
