// IMP-001: second legitimate identical purchase in a later export is called "Duplicado"; the web cannot import exactly it.
// usage: node IMP-001.mjs <apiBase>   (fresh empty database)
import { setup, uiDefaultSelections, uiTick, genericCsv, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp001');
await ctx.rule('EXEMPLO', ctx.expense);
const A = { date: '2026-10-06', description: 'MERCADO EXEMPLO', amount: '-15.00' };
const out = {};
for (const how of ['webDefault', 'webTickBoth', 'apiAllNoFlag']) {
  const acc = await ctx.account(how, 'EUR', '1000.00');
  let p = await ctx.preview(acc, genericCsv([A]), GENERIC);
  await ctx.confirm(p.batchId, uiDefaultSelections(p));
  p = await ctx.preview(acc, genericCsv([A, A]), GENERIC);
  const sels = how === 'webDefault' ? uiDefaultSelections(p) : how === 'webTickBoth' ? uiTick(ctx, p.records) : ctx.selectAll(p.records);
  if (sels.length) await ctx.confirm(p.batchId, sels);
  out[how] = { verdicts: p.records.map((r) => `${r.verdict} ${r.duplicateReason}`), sameDuplicateOf: p.records[0].duplicateOfId === p.records[1].duplicateOfId,
    movements: (await ctx.movements(acc)).length, balance: await ctx.balance(acc), expected: '2 movements, 970.000000' };
}
report('IMP-001', out.webDefault.movements !== 2 && out.webTickBoth.movements !== 2, out);
