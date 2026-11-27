// Moving the day of month to a day already past deletes the commitment of the current period.
// Needs today's day of month > 1 (household date).
import { setup, ok, today, monthEnd, verdict } from './_common.mjs';
const c = await setup(); const t = await today(); const day = Number(t.slice(8)); const m = t.slice(0, 7);
if (day === 1) { console.error('run on a day other than the 1st'); process.exit(2); }
const rule = await ok('POST', '/recurring', { name: 'Seguro', categoryId: c.exp, accountId: c.bank, expectedAmount: '80.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: day, startDate: `${m}-01` });
const cal = async () => (await ok('GET', `/calendar?from=${m}-01&to=${monthEnd(m)}`)).events.filter((e) => e.source === 'RECURRING').map((e) => [e.date, e.status, e.outstanding]);
const before = await cal();
await ok('PATCH', `/recurring/${rule.id}`, { dayOfMonth: day - 1 });
const after = await cal();
verdict(before.length === 1 && after.length === 0, { today: t, before, after });
