// IMP-013: files well inside the advertised limit (5000 lines, 1 MB) fail with HTTP 500 (Prisma P2028) or take tens of seconds.
// Timing dependent: tries 4000, 4500 and 5000 lines, twice each. usage: node IMP-013.mjs <apiBase>
import { setup, genericCsv, GENERIC, cents, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp013');
const acc = await ctx.account('big', 'EUR', '0');
const runs = [];
for (const n of [4000, 4500, 5000, 4000, 4500, 5000]) {
  const content = genericCsv(Array.from({ length: n }, (_, i) => ({ date: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`, description: `BIG ${n} ${i}`, amount: cents(-(100 + i)) })));
  const t = Date.now();
  const r = await ctx.previewRaw(acc, content, GENERIC);
  runs.push({ lines: n, chars: content.length, status: r.status, detail: r.status >= 300 ? String(r.json?.detail).slice(0, 80) : undefined, ms: Date.now() - t });
}
report('IMP-013', runs.some((r) => r.status >= 500), { runs });
