// IMP-009: bank line (expense) and card payment line confirmed at the same time: the money leaves the bank twice.
import { setup, genericCsv, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp009');
const runs = 10;
let twice = 0;
for (let i = 0; i < runs; i++) {
  const bank = await ctx.account(`bank-${i}`, 'EUR', '5000.00');
  const card = await ctx.card(`card-${i}`);
  let p = await ctx.preview(card.accountId, genericCsv([{ date: '2026-09-10', description: 'COMPRA', amount: '-1000.00' }]), GENERIC);
  await ctx.confirm(p.batchId, ctx.selectAll(p.records));
  const statementId = (await ctx.api.ok('GET', `/cards/${card.cardId}/statements`)).find((s) => Number(s.outstanding) > 0).id;
  const pb = await ctx.preview(bank, genericCsv([{ date: '2026-10-05', description: 'PAG CARTAO', amount: '-300.00' }]), GENERIC);
  const pc = await ctx.preview(card.accountId, genericCsv([{ date: '2026-10-05', description: 'PAGAMENTO', amount: '300.00' }]), GENERIC);
  await Promise.all([
    ctx.confirmRaw(pb.batchId, ctx.selectAll(pb.records)),
    ctx.confirmRaw(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: bank, statementId }]),
  ]);
  if ((await ctx.movements(bank)).length !== 1) twice++;
}
report('IMP-009', twice > 0, { runs, moneyLeftBankTwice: twice });
