// IMP-003: two unpaired-looking quotes inside unquoted text (inch marks) swallow whole rows; no error, no warning.
import { setup, uiDefaultSelections, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp003');
await ctx.rule('EXEMPLO', ctx.expense);
const acc = await ctx.account('quotes', 'EUR', '1000.00');
const csv = 'date;amount;description\n2026-10-01;-10.00;TV 55" EXEMPLO\n2026-10-02;-20.00;BB EXEMPLO\n2026-10-03;-30.00;MONITOR 27" EXEMPLO\n2026-10-04;-40.00;DD EXEMPLO';
const p = await ctx.preview(acc, csv, GENERIC);
await ctx.confirm(p.batchId, uiDefaultSelections(p));
const detail = { rowsInFile: 4, rowsInPreview: p.records.length, summary: p.summary, warnings: p.warnings, firstDescription: p.records[0].description,
  movements: (await ctx.movements(acc)).length, balance: await ctx.balance(acc), expected: '4 movements, 900.000000' };
report('IMP-003', p.records.length < 4 && p.summary.withErrors === 0 && p.warnings.length === 0, detail);
