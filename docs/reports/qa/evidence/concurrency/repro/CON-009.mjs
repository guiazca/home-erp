// CON-009: charge generation works from a rule read earlier: concurrent with an edit it re-inserts charges of the OLD
// schedule (two charges in one month), or leaves expected charges on a rule just paused. usage: node CON-009.mjs <apiBase>
import { setTimeout as delay } from 'node:timers/promises';
import { household, must, uniq, verdict } from './_client.mjs';
const { c } = await household(); const ROUNDS = 12; let twoInMonth = 0; let paused = 0; const samples = {};
const mk = async () => must(await c.post('/recurring', { name: uniq('Renda'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-05', dayOfMonth: 5, expectedAmount: '500.00' }), 'rule').id;
const charges = async (id) => must(await c.get('/recurring'), 'list').find((r) => r.id === id);
for (let r = 0; r < ROUNDS; r++) {
  const id = await mk();
  const ops = Array.from({ length: 6 }, (_, i) => delay(i * 4).then(() => c.post(`/recurring/${id}/generate`)));
  await Promise.all([delay(r % 4 * 4).then(() => c.patch(`/recurring/${id}`, { dayOfMonth: 25 })), ...ops]);
  // the list shows the next 3 open charges: with a doubled month two of them fall in the same month
  const months = (await charges(id)).nextCharges.map((x) => x.dueDate.slice(0, 7));
  if (new Set(months).size !== months.length) { twoInMonth++; samples.month = (await charges(id)).nextCharges.map((x) => x.dueDate); }
  const id2 = await mk();
  await c.patch(`/recurring/${id2}`, { isActive: false }); await c.patch(`/recurring/${id2}`, { isActive: true });
  await Promise.all([delay(r % 4 * 4).then(() => c.patch(`/recurring/${id2}`, { isActive: false })), ...Array.from({ length: 6 }, (_, i) => delay(i * 4).then(() => c.post(`/recurring/${id2}/generate`)))]);
  const after = await charges(id2);
  if (!after.isActive && after.nextCharges.some((x) => x.status === 'EXPECTED')) { paused++; samples.paused = after.nextCharges.map((x) => x.dueDate); }
}
verdict(twoInMonth + paused > 0, `two charges in one month: ${twoInMonth}/${ROUNDS}; paused rule left with expected charges: ${paused}/${ROUNDS}; ${JSON.stringify(samples)}`);
