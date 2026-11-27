// IMP-008: the card payment path never checks that the line was already imported: overlapping export or second tab pays twice.
import { setup, genericCsv, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp008');
const PURCHASE = { date: '2026-09-10', description: 'COMPRA CARTAO', amount: '-1000.00' };
const PAY = { date: '2026-10-05', description: 'PAGAMENTO RECEBIDO', amount: '300.00' };
async function world(name) {
  const bank = await ctx.account(`bank-${name}`, 'EUR', '5000.00');
  const card = await ctx.card(`card-${name}`);
  const p = await ctx.preview(card.accountId, genericCsv([PURCHASE]), GENERIC);
  await ctx.confirm(p.batchId, ctx.selectAll(p.records));
  const statementId = (await ctx.api.ok('GET', `/cards/${card.cardId}/statements`)).find((s) => Number(s.outstanding) > 0).id;
  // exactly what CardLineChoice.cardSelection() sends: no separateMovement unless the box is ticked
  const sel = (rec) => ({ recordId: rec.id, cardLine: 'PAYMENT', paymentFromAccountId: bank, statementId });
  return { bank, ...card, sel };
}
const state = async (w) => ({ bankMovements: (await ctx.movements(w.bank)).length, bankBalance: await ctx.balance(w.bank), cardBalance: await ctx.balance(w.accountId), expected: '1 bank movement, 4700.000000 / -700.000000' });
// 1. overlapping export
const w = await world('overlap');
let p = await ctx.preview(w.accountId, genericCsv([PAY]), GENERIC);
await ctx.confirm(p.batchId, [w.sel(p.records[0])]);
p = await ctx.preview(w.accountId, genericCsv([PAY]), GENERIC);
const second = await ctx.confirm(p.batchId, [w.sel(p.records[0])]);
const overlap = { secondPreviewVerdict: p.records[0].verdict, suggestion: p.records[0].cardCredit.suggestion, secondConfirm: second, ...(await state(w)) };
// 2. two tabs confirmed in parallel
const x = await world('tabs');
const [a, b] = [await ctx.preview(x.accountId, genericCsv([PAY]), GENERIC), await ctx.preview(x.accountId, genericCsv([PAY]), GENERIC)];
await Promise.all([ctx.confirmRaw(a.batchId, [x.sel(a.records[0])]), ctx.confirmRaw(b.batchId, [x.sel(b.records[0])])]);
const tabs = { verdicts: [a.records[0].verdict, b.records[0].verdict], ...(await state(x)) };
report('IMP-008', overlap.bankMovements > 1 || tabs.bankMovements > 1, { overlap, twoTabs: tabs });
