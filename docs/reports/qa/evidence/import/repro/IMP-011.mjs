// IMP-011: lines the server refuses to import are only counted in "skipped": no line, no reason.
import { setup, genericCsv, GENERIC, uiTick, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp011');
const acc = await ctx.account('skips', 'EUR', '1000.00');
const L = { date: '2026-10-06', description: 'LOJA', amount: '-40.00' };
let p = await ctx.preview(acc, genericCsv([L]), GENERIC);
await ctx.confirm(p.batchId, ctx.selectAll(p.records));
// (a) same line, bank now writes -40 instead of -40.00: preview says PROBABLE; ticking it is silently skipped
p = await ctx.preview(acc, genericCsv([{ ...L, amount: '-40' }]), GENERIC);
const a = { verdict: p.records[0].verdict, response: await ctx.confirm(p.batchId, uiTick(ctx, p.records)) };
// (b) the suggested link target already holds a line of this account: refused without a word
p = await ctx.preview(acc, genericCsv([{ ...L, date: '2026-10-07', description: 'OUTRA LOJA' }]), GENERIC);
const b = { linkCandidate: p.records[0].linkCandidate, response: await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, linkToTransactionId: p.records[0].linkCandidate.transactionId }]) };
const silent = [a, b].filter((x) => x.response.skipped > 0 && x.response.errors.length === 0).length;
report('IMP-011', silent > 0, { amountReformatted: a, refusedSuggestedLink: b });
