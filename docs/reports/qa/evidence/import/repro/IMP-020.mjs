// IMP-020: /transfers/candidates silently looks only at the 2000 newest movements of the period. Takes about 2 minutes.
import { setup, genericCsv, GENERIC, cents, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp020');
const s = await ctx.account('s', 'EUR', '0');
const d = await ctx.account('d', 'EUR', '0');
const noise = await ctx.account('noise', 'EUR', '0');
const load = async (a, rows) => { const p = await ctx.preview(a, genericCsv(rows), GENERIC); await ctx.confirm(p.batchId, ctx.selectAll(p.records)); };
await load(s, [{ date: '2026-10-02', description: 'TRF OUT', amount: '-123.45' }]);
await load(d, [{ date: '2026-10-02', description: 'TRF IN', amount: '123.45' }]);
const url = '/transfers/candidates?from=2026-10-01&to=2026-10-31';
const before = (await ctx.api.ok('GET', url)).candidates.length;
for (let part = 0; part < 2; part++) {
  await load(noise, Array.from({ length: 1000 }, (_, i) => ({ date: '2026-10-20', description: `N${part}-${i}`, amount: cents(-(100000 + part * 1000 + i)) })));
}
const after = await ctx.api.ok('GET', url);
report('IMP-020', before === 1 && after.candidates.length === 0, { candidatesBefore: before, candidatesAfter2000NewerMovements: after.candidates.length, responseKeys: Object.keys(after) });
