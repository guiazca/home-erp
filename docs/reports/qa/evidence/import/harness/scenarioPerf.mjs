// F (size): preview/confirm times on a fresh database. usage: node harness/scenarioPerf.mjs <base>
import { setup, genericCsv, GENERIC, cents } from '../repro/_lib.mjs';
const ctx = await setup(process.argv[2], 'perf');
const acc = await ctx.account('perf', 'EUR', '0');
let k = 0;
const file = (n) => genericCsv(Array.from({ length: n }, () => { k++; return { date: `2026-${String(1 + (k % 9)).padStart(2, '0')}-${String(1 + (k % 28)).padStart(2, '0')}`, description: `PERF ${k}`, amount: cents(-(100 + k)) }; }));
async function run(n, confirm) {
  const content = file(n);
  let t = Date.now();
  const r = await ctx.previewRaw(acc, content, GENERIC);
  console.log(`preview ${n} rows (${content.length} chars): ${r.status} ${r.status >= 300 ? r.json?.detail : ''} ${Date.now() - t}ms`);
  if (r.status < 300 && confirm) {
    t = Date.now();
    const c = await ctx.confirmRaw(r.json.batchId, ctx.selectAll(r.json.records));
    console.log(`  confirm ${n}: ${c.status} imported=${c.json?.imported} ${Date.now() - t}ms`);
  }
}
for (const n of [100, 500, 1000, 2000, 3000, 4000, 5000]) await run(n, false);
console.log('-- now with history');
for (const n of [1000, 2000]) await run(n, true);
for (const n of [500, 1000, 3000, 5000]) await run(n, false);
console.log('movements', (await ctx.movements(acc)).length, 'batches left in UPLOADED/PREVIEWED', (await ctx.api.ok('GET', '/imports')).map((b) => `${b.totalRecords}:${b.status}`).join(' '));
