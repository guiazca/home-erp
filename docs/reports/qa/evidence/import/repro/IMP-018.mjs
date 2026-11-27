// IMP-018: GET /imports/:id/preview forgets the line errors; the confirmation accepts a line the first preview flagged.
import { setup, GENERIC, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp018');
const acc = await ctx.account('x', 'EUR', '0');
const p = await ctx.preview(acc, 'date;description;amount\n2026-10-02;;-2.00', GENERIC);
const g = await ctx.api.ok('GET', `/imports/${p.batchId}/preview`);
const res = await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, categoryId: ctx.expense }]);
report('IMP-018', p.records[0].errors.length > 0 && g.records[0].errors.length === 0, { post: p.records[0].errors, get: g.records[0].errors, confirmOfLineWithError: res });
