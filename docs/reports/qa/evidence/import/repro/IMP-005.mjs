// IMP-005: a decimal separator that does not match the file multiplies amounts by 100 with no error or warning.
import { setup, uiDefaultSelections, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp005');
await ctx.rule('EXEMPLO', ctx.expense);
const acc = await ctx.account('dec', 'EUR', '1000.00');
// "," is the web default of the mapping step (ImportPage.tsx line 99)
const p = await ctx.preview(acc, 'date;description;amount\n2026-10-01;CAFE EXEMPLO;-12.50', { ...GENERIC, decimalSeparator: ',' });
await ctx.confirm(p.batchId, uiDefaultSelections(p));
const q = await ctx.preview(acc, 'date;description;amount\n2026-10-02;PAO EXEMPLO;-3,20', { ...GENERIC, decimalSeparator: '.' });
const detail = { fileValue1: '-12.50 with ","', parsed1: p.records[0].amount, fileValue2: '-3,20 with "."', parsed2: q.records[0].amount,
  errors: [...p.records[0].errors, ...q.records[0].errors], warnings: [...p.warnings, ...q.warnings], balance: await ctx.balance(acc), expectedBalance: '987.500000' };
report('IMP-005', p.records[0].amount === '-1250.000000' && detail.warnings.length === 0, detail);
