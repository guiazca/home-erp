// IMP-019: malformed dates are accepted as valid.
import { setup, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp019');
const acc = await ctx.account('x', 'EUR', '0');
const out = [];
for (const v of ['01/01/202', '01/10/20261', '01-10-2026 lixo', '01/10/0026']) {
  const p = await ctx.preview(acc, `date;description;amount\n${v};A;-1.00`, { ...GENERIC, dateFormat: 'DMY' });
  out.push({ value: v, parsed: p.records[0].date, errors: p.records[0].errors });
}
report('IMP-019', out.some((x) => x.errors.length === 0), out);
