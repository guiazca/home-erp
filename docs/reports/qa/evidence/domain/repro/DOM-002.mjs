// Pausing a rule hard-deletes its unpaid, already overdue charges. Needs CLOCK_FILE.
import { setup, ok, today, shift, setClock, relogin, verdict } from './_common.mjs';
setClock('');
const real = new Date().toISOString().slice(0, 10), start = shift(real, -20);
setClock(`${start}T12:00:00Z`);
const c = await setup();
const rule = await ok('POST', '/recurring', { name: 'Renda', categoryId: c.exp, accountId: c.bank, expectedAmount: '500.00', currency: 'EUR', frequency: 'MONTHLY', startDate: start });
setClock(''); await relogin();
const t = await today();
const overdue = async () => (await ok('GET', `/calendar?from=${start}&to=${t}`)).events.filter((e) => e.source === 'RECURRING').map((e) => [e.date, e.status, e.outstanding]);
const before = await overdue();
await ok('PATCH', `/recurring/${rule.id}`, { isActive: false });
const paused = await overdue();
await ok('PATCH', `/recurring/${rule.id}`, { isActive: true });
const resumed = await overdue();
verdict(before.some((e) => e[0] === start && e[1] === 'OVERDUE') && !resumed.some((e) => e[0] === start), { before, paused, resumed });
