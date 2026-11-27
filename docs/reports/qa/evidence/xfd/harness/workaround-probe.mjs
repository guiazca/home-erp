import { boot, setup, setToday } from './_lib.mjs';
const fs = await import('node:fs');
fs.writeFileSync(new URL('../clock.txt', import.meta.url).pathname, '2026-03-15T12:00:00.000Z\n');
const api = await setup(boot(120_000)); await setToday(api, '2026-03-15');
const p = await api.provider('P');
const c = (await api.post('/contracts', { providerId: p, name: 'C', currency: 'EUR', startDate: '2020-01-01' })).id;
let first, last;
for (let i = 0; i < 40; i++) { const y = 2023 + Math.floor(i / 12), m = String((i % 12) + 1).padStart(2, '0'); const b = await api.post('/bills', { providerId: p, contractId: c, periodStart: `${y}-${m}-01`, periodEnd: `${y}-${m}-28`, issueDate: `${y}-${m}-28`, dueDate: `${y}-${m}-28`, totalAmount: '10.00', currency: 'EUR', consumption: '100', consumptionUnit: 'kWh' }); first ??= b; last = b; }
const cb = await api.get(`/contracts/${c}/bills`);
console.log(`M2 workaround /contracts/:id/bills: ${cb.length} rows ${cb.at(-1).periodEnd}..${cb[0].periodEnd}`);
const v = await api.get(`/bills/${last.id}/variance`);
console.log(`M2: variance of the hidden newest bill by id works; previous=${v.previous.periodEnd}`);
const r = (await api.post('/recurring', { name: 'R', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 20, startDate: '2026-03-01', expectedAmount: '1.00' })).id;
const march = async () => (await api.get('/calendar?from=2026-03-01&to=2026-03-31')).events.filter((e) => e.id.startsWith(`recurring:${r}:`)).map((e) => e.date).join();
await api.patch(`/recurring/${r}`, { dayOfMonth: 5 }); const gone = await march();
await api.patch(`/recurring/${r}`, { dayOfMonth: 20 });
console.log(`R3 revert before old date: after 20->5 [${gone}], after back to 20 [${await march()}]`);
await api.patch(`/recurring/${r}`, { dayOfMonth: 5 }); await setToday(api, '2026-03-21');
await api.patch(`/recurring/${r}`, { dayOfMonth: 20 });
console.log(`R3 revert after old date passed: [${await march()}]`);
// C1 manual choice and C2 without lines (what the web form produces)
const p2 = await api.provider('Q');
const mk = (m, total) => api.post('/bills', { providerId: p2, periodStart: `2026-${m}-01`, periodEnd: `2026-${m}-28`, issueDate: `2026-${m}-28`, dueDate: `2026-${m}-28`, totalAmount: total, currency: 'EUR', consumption: '100', consumptionUnit: 'kWh' });
const j = await mk('01', '20.00'); await mk('02', '80.00'); const mar = await mk('03', '35.00');
const manual = await api.get(`/bills/${mar.id}/variance?previousBillId=${j.id}`);
console.log(`C1 manual previousBillId: previous=${manual.previous.totalAmount} delta=${manual.totalDelta}`);
console.log(`C2 no lines (+15 one-off inside total): price=${manual.priceEffect} narrative="${manual.narrative}" limitations=${JSON.stringify(manual.limitations)}`);
