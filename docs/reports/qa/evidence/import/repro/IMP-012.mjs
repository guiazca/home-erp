// IMP-012: preview and confirmation use different equality rules.
import { setup, genericCsv, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp012');
const out = {};
const L = { date: '2026-10-06', description: 'CAFE CENTRAL, LDA', amount: '-15.00' };
// (a) punctuation only: preview EXACT, the server imports it again when sent without separateMovement
{
  const acc = await ctx.account('punct', 'EUR', '1000.00');
  let p = await ctx.preview(acc, genericCsv([L]), GENERIC);
  await ctx.confirm(p.batchId, ctx.selectAll(p.records));
  p = await ctx.preview(acc, genericCsv([{ ...L, description: 'CAFE CENTRAL LDA' }]), GENERIC);
  const res = await ctx.confirm(p.batchId, ctx.selectAll(p.records));
  out.punctuation = { previewVerdict: p.records[0].verdict, confirmWithoutFlag: res, movements: (await ctx.movements(acc)).length, expectedConsistent: 'EXACT => not imported without separateMovement' };
}
// (b) non latin text collapses to an empty fingerprint: two different shops are "the same line"
{
  const acc = await ctx.account('nonlatin', 'EUR', '1000.00');
  const p = await ctx.preview(acc, genericCsv([{ date: '2026-10-06', description: 'Ψωμί', amount: '-4.00' }, { date: '2026-10-06', description: '東京ラーメン', amount: '-4.00' }]), GENERIC);
  out.nonLatin = { verdicts: p.records.map((r) => `${r.description}: ${r.verdict} ${r.duplicateReason}`) };
}
const present = (out.punctuation.previewVerdict === 'EXACT' && out.punctuation.movements === 2) || out.nonLatin.verdicts.some((v) => v.includes('EXACT'));
report('IMP-012', present, out);
