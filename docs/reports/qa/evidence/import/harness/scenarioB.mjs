// Scenario B (same file repeatedly / concurrently) and D (partial overlaps).
import { toMicro, cents, uiDefaultSelections, GENERIC, genericCsv } from '../repro/_lib.mjs';
import { session } from './session.mjs';
import { generate } from './scenarioA.mjs';

const ctx = await session(process.argv[2] ?? 'http://127.0.0.1:3343');
await ctx.rule('EXEMPLO', ctx.expense, 100).catch(() => {});
await ctx.rule('ORDENADO EXEMPLO', ctx.income, 50).catch(() => {});

const dd = (d) => String(d).padStart(2, '0');
const moves = generate(777, 'repeats');
const asRows = (ms) => ms.map((m) => ({ date: `2026-10-${dd(m.day)}`, description: m.desc, amount: cents(m.cents) }));
const expectedBal = (ms) => String(1000000n * 10000n + ms.reduce((s, m) => s + BigInt(m.cents) * 10000n, 0n));
const state = async (acc) => ({ count: (await ctx.movements(acc)).length, balance: String(toMicro(await ctx.balance(acc))) });
const verdict = (s, ms) => (s.count === ms.length && s.balance === expectedBal(ms) ? 'OK' : `WRONG (expected ${ms.length}/${expectedBal(ms)})`);
const file = genericCsv(asRows(moves));
let n = 0;
const newAcc = () => ctx.account(`B-${Date.now()}-${++n}`, 'EUR', '10000.00');
const sum = (rs) => rs.reduce((a, r) => ({ imported: a.imported + (r.json?.imported ?? 0), skipped: a.skipped + (r.json?.skipped ?? 0), errors: a.errors + (r.json?.errors?.length ?? 0), status: [...new Set([...a.status, r.status])] }), { imported: 0, skipped: 0, errors: 0, status: [] });

// B1: ten sequential loads of one file, every line sent, never separateMovement
{
  const acc = await newAcc();
  const per = [];
  for (let i = 0; i < 10; i++) {
    const p = await ctx.preview(acc, file, GENERIC);
    const r = await ctx.confirm(p.batchId, ctx.selectAll(p.records));
    per.push(`${r.imported}/${r.skipped}${i > 0 ? ` exact=${p.summary.exactDuplicates}/${p.summary.total}` : ''}`);
  }
  const s = await state(acc);
  console.log('B1 sequential x10 api-all', verdict(s, moves), s.count, per.join(' | '));
}
// B2: ten sequential loads, UI defaults
{
  const acc = await newAcc();
  const per = [];
  for (let i = 0; i < 10; i++) {
    const p = await ctx.preview(acc, file, GENERIC);
    const sels = uiDefaultSelections(p);
    if (!sels.length) { per.push('nothing preselected'); continue; }
    const r = await ctx.confirm(p.batchId, sels);
    per.push(`${r.imported}/${r.skipped}`);
  }
  const s = await state(acc);
  console.log('B2 sequential x10 ui-defaults', s.count, 'of', moves.length, '|', per.join(' | '));
}
// B3: two previews created before either is confirmed
{
  const acc = await newAcc();
  const p1 = await ctx.preview(acc, file, GENERIC);
  const p2 = await ctx.preview(acc, file, GENERIC);
  const r1 = await ctx.confirm(p1.batchId, ctx.selectAll(p1.records));
  const r2 = await ctx.confirm(p2.batchId, ctx.selectAll(p2.records));
  const s = await state(acc);
  console.log('B3 two tabs, sequential confirm', verdict(s, moves), r1.imported, r1.skipped, '|', r2.imported, r2.skipped, 'errors', r2.errors.length);
}
// B4/B5: parallel confirms. Small and large files, same batch and different batches.
for (const [label, lines, parallel] of [['small', 20, 2], ['small', 20, 10], ['large', 600, 2], ['large', 600, 10]]) {
  const rows = Array.from({ length: lines }, (_, i) => ({ date: `2026-10-${dd(1 + (i % 28))}`, description: `PARALELO EXEMPLO ${i}`, amount: cents(-(1000 + i)) }));
  const total = rows.reduce((s, r) => s + toMicro(r.amount), 0n);
  for (const mode of ['same-batch', 'different-batches']) {
    const acc = await newAcc();
    const previews = [];
    for (let i = 0; i < (mode === 'same-batch' ? 1 : parallel); i++) previews.push(await ctx.preview(acc, genericCsv(rows), GENERIC));
    const t0 = Date.now();
    const results = await Promise.all(Array.from({ length: parallel }, (_, i) => {
      const p = previews[mode === 'same-batch' ? 0 : i];
      return ctx.confirmRaw(p.batchId, ctx.selectAll(p.records));
    }));
    const ms = Date.now() - t0;
    const s = await state(acc);
    const ok = s.count === lines && s.balance === String(10000n * 1000000n + total);
    console.log(`B4 ${mode} ${label}(${lines}) x${parallel}: count=${s.count} ${ok ? 'OK' : 'WRONG/INCOMPLETE'} ${JSON.stringify(sum(results))} ${ms}ms`,
      results.filter((r) => r.status >= 300).slice(0, 2).map((r) => `${r.status} ${r.json?.detail}`));
  }
}
// D: partial overlaps
for (const strategy of ['api', 'ui']) {
  const acc = await newAcc();
  const trail = [];
  let covered = new Set();
  for (const [a, b] of [[1, 15], [10, 20], [15, 31], [1, 31], [1, 31]]) {
    const slice = moves.filter((m) => m.day >= a && m.day <= b);
    const p = await ctx.preview(acc, genericCsv(asRows(slice)), GENERIC);
    const sels = strategy === 'api' ? ctx.selectAll(p.records) : uiDefaultSelections(p);
    const r = sels.length ? await ctx.confirm(p.batchId, sels) : { imported: 0, skipped: 0 };
    slice.forEach((m) => covered.add(m));
    const s = await state(acc);
    const want = moves.filter((m) => covered.has(m));
    trail.push(`${a}-${b}: imp=${r.imported} skip=${r.skipped} count=${s.count}/${want.length} balDiff=${BigInt(s.balance) - BigInt(expectedBal(want))}`);
  }
  console.log(`D ${strategy}:\n  ${trail.join('\n  ')}`);
}
