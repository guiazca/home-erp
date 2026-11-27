// /bills/history/:providerId returns the 36 OLDEST bills: newer ones vanish from the utilities screen.
import { setup, ok, verdict } from './_common.mjs';
await setup();
const providerId = (await ok('POST', '/providers', { name: 'Agua' })).id;
let last;
for (let i = 0; i < 37; i++) {
  const m = `${2023 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; last = `${m}-28`;
  await ok('POST', '/bills', { providerId, periodStart: `${m}-01`, periodEnd: last, issueDate: last, dueDate: last, totalAmount: `${10 + i}.00`, currency: 'EUR' });
}
const h = await ok('GET', `/bills/history/${providerId}`);
verdict(h.at(-1).periodEnd !== last, { registered: 37, returned: h.length, newestRegistered: last, newestReturned: h.at(-1).periodEnd });
