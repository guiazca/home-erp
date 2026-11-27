// After the process is off for longer than the 6-charge horizon, the periods in between are never created:
// not in the calendar, never reported missing. Needs CLOCK_FILE.
import { setup, ok, today, shift, setClock, relogin, verdict } from './_common.mjs';
setClock('');
const real = new Date().toISOString().slice(0, 10), start = shift(real, -91);
setClock(`${start}T12:00:00Z`);
const c = await setup();
const rule = await ok('POST', '/recurring', { name: 'Mesada semanal', categoryId: c.exp, accountId: c.bank, expectedAmount: '20.00', currency: 'EUR', frequency: 'WEEKLY', startDate: start });
setClock(''); await relogin();
await ok('POST', `/recurring/${rule.id}/generate`); await ok('POST', '/inbox/run-checks');
const t = await today();
const dates = (await ok('GET', `/calendar?from=${start}&to=${shift(t, -1)}`)).events.filter((e) => e.source === 'RECURRING').map((e) => e.date);
const expected = []; for (let d = start; d < t; d = shift(d, 7)) expected.push(d);
verdict(dates.length < expected.length, { weeksDue: expected.length, shown: dates.length, missing: expected.filter((d) => !dates.includes(d)) });
