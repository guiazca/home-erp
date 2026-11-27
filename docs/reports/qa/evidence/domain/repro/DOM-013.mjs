// A recurrence paid with a meal card is counted as bank money to pay in the dashboard and calendar totals.
import { setup, ok, today, verdict } from './_common.mjs';
const c = await setup(); const t = await today();
const vr = (await ok('POST', '/benefit-cards', { name: 'VR', currency: 'EUR', openingBalance: '200' })).id;
await ok('POST', '/recurring', { name: 'Refeitorio (pago com VR)', accountId: vr, categoryId: c.exp, expectedAmount: '40.00', currency: 'EUR', frequency: 'MONTHLY', startDate: t });
const up = (await ok('GET', '/dashboard/summary')).upcoming;
verdict(up.totalByCurrency.EUR !== undefined, { upcomingTotal: up.totalByCurrency, items: up.items.map((i) => [i.label, i.amount, i.includedInStatement]) });
