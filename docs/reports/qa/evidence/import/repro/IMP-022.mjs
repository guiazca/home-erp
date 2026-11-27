// IMP-022: an optional mapping column set back to "Nenhuma" is sent as "" by the web and the whole analysis is refused with an opaque message.
import { setup, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp022');
const acc = await ctx.account('x');
const out = {};
for (const extra of [{ externalId: '' }, { debit: '' }]) {
  const r = await ctx.previewRaw(acc, 'date;description;amount\n2026-10-01;A;-1.00', { ...GENERIC, ...extra });
  out[JSON.stringify(extra)] = `${r.status} ${r.json?.detail ?? ''}`;
}
report('IMP-022', Object.values(out).every((v) => v.startsWith('400')), out);
