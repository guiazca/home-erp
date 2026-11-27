// IMP-002: three different movements with the same value in the "bank identifier" column: all NEW and preselected, only one is imported, no reason given.
import { setup, uiDefaultSelections, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp002');
await ctx.rule('EXEMPLO', ctx.expense);
const acc = await ctx.account('ext', 'EUR', '1000.00');
const csv = 'date;description;amount;ref\n2026-10-01;AA EXEMPLO;-10.00;000\n2026-10-02;BB EXEMPLO;-20.00;000\n2026-10-03;CC EXEMPLO;-30.00;000';
const p = await ctx.preview(acc, csv, { ...GENERIC, externalId: 'ref' });
const sels = uiDefaultSelections(p);
const res = await ctx.confirm(p.batchId, sels);
const detail = { verdicts: p.records.map((r) => r.verdict), preselected: sels.length, response: res, movements: (await ctx.movements(acc)).length, balance: await ctx.balance(acc), expected: '3 movements, 940.000000' };
report('IMP-002', detail.preselected === 3 && detail.movements < 3, detail);
