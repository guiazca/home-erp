// IMP-016: invalid content produces HTTP 500 instead of a reported line / 400.
import { setup, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp016');
const acc = await ctx.account('x', 'EUR', '0');
const out = {};
for (const [name, line] of Object.entries({ nulByte: '2026-10-01;A\u0000B;-1.00', hugeAmount: '2026-10-01;A;-999999999999999999999.00', loneSurrogate: '2026-10-01;A\ud800B;-1.00' })) {
  const r = await ctx.previewRaw(acc, `date;description;amount\n${line}`, GENERIC);
  out[name] = r.status;
}
report('IMP-016', Object.values(out).some((s) => s >= 500), out);
