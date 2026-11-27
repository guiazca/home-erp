import { setup, genericCsv, GENERIC, uiDefaultSelections, uiTick } from '../repro/_lib.mjs';
const ctx = await setup(process.argv[2] ?? 'http://127.0.0.1:3343', 'probe');
await ctx.rule('super', ctx.expense);
const acc = await ctx.account('Probe A', 'EUR', '1000.00');
// day N: one coffee; day N+1: two identical coffees
const r = (date, description, amount) => ({ date, description, amount });
const day1 = genericCsv([r('2026-10-06', 'SUPER EXEMPLO', '-15.00')]);
let p = await ctx.preview(acc, day1, GENERIC);
console.log('d1', p.summary, await ctx.confirm(p.batchId, uiDefaultSelections(p)));
const day2 = genericCsv([r('2026-10-06', 'SUPER EXEMPLO', '-15.00'), r('2026-10-06', 'SUPER EXEMPLO', '-15.00')]);
p = await ctx.preview(acc, day2, GENERIC);
console.log(p.records.map(x=>[x.verdict,x.duplicateReason,x.duplicateOfId?.slice(-4), x.linkCandidate]));
console.log('ui default sels', uiDefaultSelections(p).length);
const p2 = await ctx.preview(acc, day2, GENERIC);
console.log('api-all', await ctx.confirm(p2.batchId, ctx.selectAll(p2.records)), (await ctx.movements(acc)).length, await ctx.balance(acc));
// user ticks both EXACT in the UI
const acc2 = await ctx.account('Probe B', 'EUR', '1000.00');
p = await ctx.preview(acc2, day1, GENERIC);
await ctx.confirm(p.batchId, uiDefaultSelections(p));
p = await ctx.preview(acc2, day2, GENERIC);
console.log('ui tick both', await ctx.confirm(p.batchId, uiTick(ctx, p.records)), (await ctx.movements(acc2)).length, await ctx.balance(acc2));

// duplicate external ids
const acc3 = await ctx.account('Probe C', 'EUR', '1000.00');
const EXT = { ...GENERIC, externalId: 'ref' };
const csv = 'date;description;amount;ref\n2026-10-01;SUPER A;-10.00;000\n2026-10-02;SUPER B;-20.00;000\n2026-10-03;SUPER C;-30.00;000';
p = await ctx.preview(acc3, csv, EXT);
console.log(p.records.map(x=>[x.verdict,x.externalId,x.duplicateReason]), uiDefaultSelections(p).length);
console.log('confirm ui', await ctx.confirm(p.batchId, uiDefaultSelections(p)), (await ctx.movements(acc3)).length, await ctx.balance(acc3));
const csvLater = 'date;description;amount;ref\n2026-10-09;SUPER D;-99.00;000';
p = await ctx.preview(acc3, csvLater, EXT);
console.log(p.records.map(x=>[x.verdict,x.duplicateReason]));

// stray quote
const acc4 = await ctx.account('Probe D', 'EUR', '1000.00');
const q = 'date;amount;description\n2026-10-01;-10.00;SUPER TV 55" BLACK\n2026-10-02;-20.00;SUPER B\n2026-10-03;-30.00;SUPER C\n2026-10-04;-40.00;SUPER D';
p = await ctx.preview(acc4, q, GENERIC);
console.log(p.summary, p.records.map(x=>[x.lineNumber,x.amount,x.verdict,x.description, x.errors]), p.warnings);
console.log('confirm', await ctx.confirm(p.batchId, uiDefaultSelections(p)), (await ctx.movements(acc4)).length, await ctx.balance(acc4));

// decimal separator mismatch
const acc5 = await ctx.account('Probe E', 'EUR', '0');
p = await ctx.preview(acc5, 'date;description;amount\n2026-10-01;SUPER A;-12.50', { ...GENERIC, decimalSeparator: ',' });
console.log('dot value with comma mapping', p.records.map(x=>[x.amount,x.verdict,x.errors]), p.warnings);
p = await ctx.preview(acc5, 'date;description;amount\n2026-10-01;SUPER A;-12,50', { ...GENERIC, decimalSeparator: '.' });
console.log('comma value with dot mapping', p.records.map(x=>[x.amount,x.verdict,x.errors]), p.warnings);
