// Card statements: payment lines, overlaps, bank row + card row in both orders (ADR-0021, D16).
import { toMicro, uiDefaultSelections, GENERIC, genericCsv } from '../repro/_lib.mjs';
import { session } from './session.mjs';

const ctx = await session(process.argv[2] ?? 'http://127.0.0.1:3343');
const { api } = ctx;
await ctx.rule('EXEMPLO', ctx.expense, 100).catch(() => {});
let n = 0;
const uniq = () => `${Date.now()}-${++n}`;
const row = (date, description, amount) => ({ date, description, amount });
const st = async (a) => `${(await ctx.movements(a)).length} mov/${await ctx.balance(a)}`;
const statements = async (cardId) => (await api.ok('GET', `/cards/${cardId}/statements`)).map((s) => `${s.closingDate} total=${s.totalAmount} paid=${s.paidAmount} out=${s.outstanding}`);
const prev = (a, rows) => ctx.preview(a, genericCsv(rows), GENERIC);
const world = async () => {
  const bank = await ctx.account(`bank-${uniq()}`, 'EUR', '5000.00');
  const card = await ctx.card(`card-${uniq()}`, 'EUR', 25, 5);
  return { bank, ...card };
};
const PURCHASE = row('2026-09-10', 'COMPRA CARTAO EXEMPLO', '-1000.00');
const PAYLINE = row('2026-10-05', 'PAGAMENTO RECEBIDO EXEMPLO', '300.00');
const BANKLINE = row('2026-10-05', 'PAG CARTAO CREDITO EXEMPLO', '-300.00');
const loadPurchase = async (w) => { const p = await prev(w.accountId, [PURCHASE]); await ctx.confirm(p.batchId, ctx.selectAll(p.records)); };
const owing = async (w) => (await api.ok('GET', `/cards/${w.cardId}/statements`)).filter((s) => Number(s.outstanding) > 0).sort((a, b) => a.closingDate.localeCompare(b.closingDate))[0]?.id;
const paySel = async (w, rec, extra = {}) => ({ recordId: rec.id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: await owing(w), ...extra });
const err = (r) => `imp=${r.imported} skip=${r.skipped} err=${r.errors.map((e) => e.message).join('|')}`;

console.log('== K1 card statement with a payment line, loaded again in the next (overlapping) export');
{
  const w = await world(); await loadPurchase(w);
  let p = await prev(w.accountId, [PURCHASE, PAYLINE]);
  console.log('  first :', p.records.map((r) => r.verdict), err(await ctx.confirm(p.batchId, [await paySel(w, p.records[1])])));
  console.log('  card', await st(w.accountId), 'bank', await st(w.bank), await statements(w.cardId));
  p = await prev(w.accountId, [PURCHASE, PAYLINE]);
  const rec = p.records[1];
  console.log('  second preview:', p.records.map((r) => r.verdict), 'existingPayment', rec.cardCredit.existingPayment, 'suggestion', rec.cardCredit.suggestion?.kind);
  console.log('  web default sends', uiDefaultSelections(p).length, '| person picks "Pagamento" on the line marked Duplicado (exact body the web builds, no separateMovement):');
  console.log('  ', err(await ctx.confirm(p.batchId, [await paySel(w, rec)])));
  console.log('  card', await st(w.accountId), 'bank', await st(w.bank), '(correct: card 2 mov/-700, bank 1 mov/4700)');
}
console.log('== K2 two tabs: two previews of one card file, both confirm the payment (sequential, then parallel x10)');
{
  const w = await world(); await loadPurchase(w);
  const p1 = await prev(w.accountId, [PAYLINE]); const p2 = await prev(w.accountId, [PAYLINE]);
  console.log('  1:', err(await ctx.confirm(p1.batchId, [await paySel(w, p1.records[0])])));
  console.log('  2:', err(await ctx.confirm(p2.batchId, [await paySel(w, p2.records[0])])));
  console.log('  card', await st(w.accountId), 'bank', await st(w.bank));
  let dup = 0;
  for (let i = 0; i < 10; i++) {
    const x = await world(); await loadPurchase(x);
    const a = await prev(x.accountId, [PAYLINE]); const b = await prev(x.accountId, [PAYLINE]);
    const sa = await paySel(x, a.records[0]); const sb = await paySel(x, b.records[0]);
    await Promise.all([ctx.confirmRaw(a.batchId, [sa]), ctx.confirmRaw(b.batchId, [sb])]);
    if ((await ctx.movements(x.bank)).length !== 1) dup++;
  }
  console.log('  parallel: duplicated payment in', dup, 'of 10');
}
console.log('== K2b same batch, payment confirmed twice in parallel (x10)');
{
  let bad = 0;
  for (let i = 0; i < 10; i++) {
    const x = await world(); await loadPurchase(x);
    const a = await prev(x.accountId, [PAYLINE]); const s = await paySel(x, a.records[0]);
    await Promise.all([ctx.confirmRaw(a.batchId, [s]), ctx.confirmRaw(a.batchId, [s])]);
    if ((await ctx.movements(x.bank)).length !== 1) bad++;
  }
  console.log('  wrong in', bad, 'of 10');
}
console.log('== K3 card refund line: overlap and two tabs');
{
  const w = await world(); await loadPurchase(w);
  const REF = row('2026-09-12', 'ESTORNO EXEMPLO', '20.00');
  const p1 = await prev(w.accountId, [REF]); const p2 = await prev(w.accountId, [REF]);
  const sel = (p) => [{ recordId: p.records[0].id, cardLine: 'REFUND', categoryId: ctx.income }];
  console.log('  ', err(await ctx.confirm(p1.batchId, sel(p1))), '|', err(await ctx.confirm(p2.batchId, sel(p2))), await st(w.accountId), '(correct 2 mov/-980)');
}
console.log('== K4 order BANK first (as expense), then card statement');
{
  const w = await world(); await loadPurchase(w);
  let pb = await prev(w.bank, [BANKLINE]);
  console.log('  bank preview', pb.records[0].verdict, 'recordedCardPayment', pb.records[0].recordedCardPayment, err(await ctx.confirm(pb.batchId, ctx.selectAll(pb.records))));
  let pc = await prev(w.accountId, [PAYLINE]);
  console.log('  card payment while expense stands:', err(await ctx.confirm(pc.batchId, [await paySel(w, pc.records[0])])));
  const exp = (await ctx.movements(w.bank))[0]; await ctx.cancel(exp.id);
  pc = await prev(w.accountId, [PAYLINE]);
  console.log('  after cancelling expense:', err(await ctx.confirm(pc.batchId, [await paySel(w, pc.records[0])])));
  pb = await prev(w.bank, [BANKLINE]);
  console.log('  bank reimport', pb.records[0].verdict, 'recorded?', !!pb.records[0].recordedCardPayment, 'ui default sends', uiDefaultSelections(pb).length);
  console.log('  link:', err(await ctx.confirm(pb.batchId, [{ recordId: pb.records[0].id, linkToTransactionId: pb.records[0].recordedCardPayment.linkTo }])));
  const rb = await prev(w.bank, [BANKLINE]); const rc = await prev(w.accountId, [PURCHASE, PAYLINE]);
  console.log('  reimport both: bank', rb.records.map((r) => r.verdict), 'card', rc.records.map((r) => r.verdict), 'api bank:', err(await ctx.confirm(rb.batchId, ctx.selectAll(rb.records))), '| bank', await st(w.bank), 'card', await st(w.accountId));
}
console.log('== K5 order CARD first, then bank statement; direct API without link');
{
  const w = await world(); await loadPurchase(w);
  const pc = await prev(w.accountId, [PAYLINE]); await ctx.confirm(pc.batchId, [await paySel(w, pc.records[0])]);
  let pb = await prev(w.bank, [BANKLINE]);
  console.log('  bank preview', pb.records[0].verdict, 'ui default sends', uiDefaultSelections(pb).length);
  console.log('  api as plain expense:', err(await ctx.confirm(pb.batchId, ctx.selectAll(pb.records))));
  console.log('  link:', err(await ctx.confirm(pb.batchId, [{ recordId: pb.records[0].id, linkToTransactionId: pb.records[0].recordedCardPayment.linkTo }])));
  const rb = await prev(w.bank, [BANKLINE]); const rc = await prev(w.accountId, [PAYLINE]);
  console.log('  reimport: bank', rb.records[0].verdict, 'card', rc.records[0].verdict, '| bank', await st(w.bank), 'card', await st(w.accountId));
}
console.log('== K5b bank line dated 6 days after the recorded payment (outside the 5-day window)');
{
  const w = await world(); await loadPurchase(w);
  const pc = await prev(w.accountId, [PAYLINE]); await ctx.confirm(pc.batchId, [await paySel(w, pc.records[0])]);
  const pb = await prev(w.bank, [{ ...BANKLINE, date: '2026-10-11' }]);
  console.log('  ', pb.records[0].verdict, pb.records[0].recordedCardPayment, 'ui default sends', uiDefaultSelections(pb).length, '(documented limit of ADR-0021 if 1)');
}
console.log('== K6 race: bank line (expense) and card payment line confirmed at the same time, x20');
{
  let twice = 0; const msgs = {};
  for (let i = 0; i < 20; i++) {
    const w = await world(); await loadPurchase(w);
    const pb = await prev(w.bank, [BANKLINE]); const pc = await prev(w.accountId, [PAYLINE]);
    const s = await paySel(w, pc.records[0]);
    const rr = await Promise.all([ctx.confirmRaw(pb.batchId, ctx.selectAll(pb.records)), ctx.confirmRaw(pc.batchId, [s])]);
    const bankMov = (await ctx.movements(w.bank)).length;
    if (bankMov !== 1) twice++;
    const k = rr.map((r) => `${r.status}:${r.json?.imported}`).join(' / ') + ` bankMov=${bankMov}`;
    msgs[k] = (msgs[k] ?? 0) + 1;
  }
  console.log('  money left the bank twice with no refusal in', twice, 'of 20', JSON.stringify(msgs));
}
console.log('== K6b two previews made BEFORE either side was confirmed, then confirmed one after the other with web defaults');
{
  const w = await world(); await loadPurchase(w);
  const pb = await prev(w.bank, [BANKLINE]); const pc = await prev(w.accountId, [PAYLINE]);
  console.log('  card:', err(await ctx.confirm(pc.batchId, [await paySel(w, pc.records[0])])));
  console.log('  bank:', err(await ctx.confirm(pb.batchId, uiDefaultSelections(pb))), '| bank', await st(w.bank));
}
console.log('== H7 bank debit + card credit imported as refund, then paired -> card payment; reimport both');
{
  const w = await world(); await loadPurchase(w);
  const pb = await prev(w.bank, [BANKLINE]); await ctx.confirm(pb.batchId, ctx.selectAll(pb.records));
  const pc = await prev(w.accountId, [PAYLINE]); await ctx.confirm(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'REFUND', categoryId: ctx.income }]);
  const d = (await ctx.movements(w.bank))[0]; const c = (await ctx.movements(w.accountId)).find((t) => t.kind === 'INCOME');
  const r = await api.raw('POST', '/transfers/pair', { debitTransactionId: d.id, creditTransactionId: c.id, statementId: await owing(w) });
  console.log('  pair', r.status, r.json?.detail ?? '', '| bank', await st(w.bank), 'card', await st(w.accountId), await statements(w.cardId));
  const rb = await prev(w.bank, [BANKLINE]); const rc = await prev(w.accountId, [PURCHASE, PAYLINE]);
  console.log('  reimport verdicts bank', rb.records.map((x) => x.verdict), 'card', rc.records.map((x) => x.verdict));
  console.log('  api bank:', err(await ctx.confirm(rb.batchId, ctx.selectAll(rb.records))), '| card as PAYMENT without separateMovement:', err(await ctx.confirm(rc.batchId, [await paySel(w, rc.records[1], { allowExcess: true })])));
  console.log('  final bank', await st(w.bank), 'card', await st(w.accountId), '(correct: bank 1 mov/4700, card 2 mov/-700)');
}
