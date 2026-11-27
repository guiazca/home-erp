// What do the calendar and the dashboard show for the states left by CON-004, CON-009 and CON-015?
// usage: QA_DB=repro node calendar-effects.mjs <apiBase>
import { setTimeout as delay } from 'node:timers/promises';
import { household, must, uniq, sql, one, today } from './lib.mjs';
const iso = (d) => d.toISOString().slice(0, 10);
const events = async (h, name, from, to) => must(await h.c.get(`/calendar?from=${from}&to=${to}&source=RECURRING`), 'calendar').events.filter((e) => e.title === name);
const rule = async (h, name, extra = {}) => must(await h.c.post('/recurring', { name, currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01', expectedAmount: '500.00', ...extra }), 'rule').id;

// CON-015: one payment matched to two charges
for (let attempt = 0; attempt < 6; attempt++) {
  const h = await household(); const A = await h.account(); const names = [uniq('Agua'), uniq('Renda')];
  const ids = [await rule(h, names[0]), await rule(h, names[1])];
  const charges = ids.map((id) => one(`select id from expected_charges where "ruleId"='${id}' order by "dueDate" limit 1`));
  const tx = await h.expense(A, '500.00', today());
  const rs = await Promise.all(charges.map((c) => h.c.post(`/recurring/charges/${c}/match`, { transactionId: tx })));
  if (!rs.every((r) => r.status < 300)) continue;
  const seen = [];
  for (const n of names) { const [e] = await events(h, n, '2026-12-01', '2026-12-31'); seen.push({ status: e?.status, outstanding: e?.outstanding }); }
  console.log(JSON.stringify({ case: 'CON-015 one 500.00 payment, two charges', matchStatuses: rs.map((r) => r.status), calendar: seen, paymentsInLedger: Number(one(`select count(*) from transactions where "householdId"='${h.id}' and kind='EXPENSE' and status<>'CANCELLED'`)) }));
  break;
}
// CON-004: paid charge overwritten to MISSING by run-checks
for (let attempt = 0; attempt < 6; attempt++) {
  const h = await household(); const A = await h.account(); const rows = [];
  for (let i = 0; i < 25; i++) { const name = uniq('Servico'); const id = await rule(h, name, { startDate: '2026-12-20', expectedAmount: '10.00', toleranceDays: 0 }); const ch = one(`insert into expected_charges(id,"ruleId","dueDate","expectedAmount",currency,status,"updatedAt") values (gen_random_uuid(),'${id}','2026-09-01',10,'EUR','EXPECTED',now()) returning id`); rows.push({ name, ch }); }
  const order = sql(`select id from expected_charges where id in (${rows.map((r) => `'${r.ch}'`).join(',')}) and status='EXPECTED'`).map((r) => r[0]);
  const victim = rows.find((r) => r.ch === order.at(-1));
  const tx = await h.expense(A, '10.00', '2026-09-02');
  const sweep = h.c.post('/inbox/run-checks', {}); await delay(40);
  const m = await h.c.post(`/recurring/charges/${victim.ch}/match`, { transactionId: tx }); await sweep;
  const state = one(`select status from expected_charges where id='${victim.ch}'`);
  if (m.status >= 300 || state !== 'MISSING') continue;
  const [e] = await events(h, victim.name, '2026-09-01', '2026-09-30');
  console.log(JSON.stringify({ case: 'CON-004 charge paid, then forced to MISSING', matchStatus: m.status, calendar: { status: e?.status, outstanding: e?.outstanding } }));
  break;
}
// CON-009: paused rule keeping EXPECTED charges
for (let attempt = 0; attempt < 8; attempt++) {
  const h = await household(); const name = uniq('Pausada'); const id = await rule(h, name);
  await Promise.all([delay(attempt % 4 * 4).then(() => h.c.patch(`/recurring/${id}`, { isActive: false })), ...Array.from({ length: 6 }, (_, i) => delay(i * 4).then(() => h.c.post(`/recurring/${id}/generate`, {})))]);
  const n = Number(one(`select count(*) from expected_charges where "ruleId"='${id}' and status='EXPECTED'`)); if (!n) continue;
  const ev = await events(h, name, today(), iso(new Date(Date.now() + 200 * 864e5)));
  const dash = must(await h.c.get('/dashboard/summary'), 'dash');
  console.log(JSON.stringify({ case: 'CON-009 paused rule', expectedChargesLeft: n, calendarEvents: ev.length, calendarStatuses: [...new Set(ev.map((e) => e.status))], dashboardUpcomingItems: dash.upcoming.items.filter((x) => x.label === name).length }));
  break;
}
// CON-002: duplicate rule created in parallel
for (let attempt = 0; attempt < 6; attempt++) {
  const h = await household(); const name = uniq('Renda'); const start = iso(new Date(Date.now() + 5 * 864e5));
  await Promise.all([0, 1].map(() => h.c.post('/recurring', { name, currency: 'EUR', frequency: 'MONTHLY', startDate: start, expectedAmount: '500.00' })));
  const dash = must(await h.c.get('/dashboard/summary'), 'dash'); const mine = dash.upcoming.items.filter((x) => x.label === name);
  if (mine.length < 2) continue;
  console.log(JSON.stringify({ case: 'CON-002 duplicate rule', dashboardUpcomingItems: mine.length, upcomingTotalByCurrency: dash.upcoming.totalByCurrency }));
  break;
}
