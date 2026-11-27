// IMP-006: the amount parser discards every unknown character, inventing values and flipping signs.
import { setup, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp006');
const acc = await ctx.account('parse', 'EUR', '0');
const bad = [];
const out = [];
const check = async (label, content, acceptable, sep = ',') => {
  const p = await ctx.preview(acc, content, { ...GENERIC, decimalSeparator: sep });
  const r = p.records[0];
  const wrong = r.errors.length === 0 && r.amount !== acceptable;
  out.push({ label, parsed: r.amount, acceptable: `${acceptable} or an error`, errors: r.errors });
  if (wrong) bad.push(label);
};
const one = (v) => `date;description;amount\n2026-10-01;X;"${v}"`;
await check('unicode minus U+2212 "−12,50"', one('−12,50'), '-12.500000');
await check('en dash "–12,50"', one('–12,50'), '-12.500000');
await check('debit suffix "12,50 D"', one('12,50 D'), '-12.500000');
await check('exponent "1.5e3" (separator ".")', one('1.5e3'), '1500.000000', '.');
await check('annotation "12,50 (2x)"', one('12,50 (2x)'), '12.500000');
await check('text "REF 123"', one('REF 123'), null);
await check('unquoted ";" in description shifts columns (real amount -45.00)', 'date;description;amount\n2026-10-01;COMPRA; REF 123;-45.00', '-45.000000', '.');
await check('duplicate "amount" header (first column -1.00)', 'date;description;amount;amount\n2026-10-01;X;-1.00;999.00', '-1.000000', '.');
report('IMP-006', bad.length > 0, { wronglyAccepted: bad, cases: out });
