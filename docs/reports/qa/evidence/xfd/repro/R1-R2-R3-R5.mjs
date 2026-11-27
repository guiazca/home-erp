// R1/R2/R3/R5: recurrence claims with a controlled "today". Fresh empty database; API with the
// clock shim (see lib/api.sh) and XFD_CLOCK_FILE = its FAKE_NOW_FILE (default ../clock.txt).
// `POST /recurring/:id/generate` is the same call the 6-hourly / start-up top-up makes.
import { boot, setup, setToday, verdicts, control } from './_lib.mjs';
const fs = await import('node:fs');
const clockFile = process.env.XFD_CLOCK_FILE ?? new URL('../clock.txt', import.meta.url).pathname;
fs.writeFileSync(clockFile, '2026-03-03T12:00:00.000Z\n');
const api = await setup(boot(120_000));
await setToday(api, '2026-03-03');
const acc = await api.account('Conta');

const mkRule = async (name, extra = {}) => {
  const category = await api.category(`Cat ${name}`);
  const r = await api.post('/recurring', { name, categoryId: category, currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 10, startDate: '2026-01-01', expectedAmount: '40.00', toleranceDays: 5, ...extra });
  return { id: r.id, name, category };
};
const charges = async (rule) => (await api.get('/recurring')).find((r) => r.id === rule.id);
/** What a person sees in the calendar for this rule in a month. */
const cal = async (rule, month) => (await api.get(`/calendar?from=${month}-01&to=${month}-28`)).events
  .filter((e) => e.id.startsWith(`recurring:${rule.id}:`)).map((e) => `${e.date}:${e.status}${e.expectedChargeId ? '(actionable)' : ''}`);
const upcoming = async (rule) => (await api.get('/dashboard/summary')).upcoming.items.filter((i) => i.label === rule.name && i.dueDate.startsWith('2026-03')).map((i) => `${i.dueDate}:${i.amount}`);
const chargeOn = async (rule, date) => {
  const ev = (await api.get(`/calendar?from=${date}&to=${date}`)).events.find((e) => e.id === `recurring:${rule.id}:${date}`);
  return ev?.expectedChargeId;
};

console.log('\n--- R1 paid, then the day changes (today 2026-03-03)');
const paid = await mkRule('R1 paga');
const tx = await api.expense(acc, paid.category, '40.00', '2026-03-03', 'pagamento R1');
await api.post(`/recurring/charges/${await chargeOn(paid, '2026-03-10')}/match`, { transactionId: tx });
const before = await cal(paid, '2026-03');
const upBefore = await upcoming(paid);
control('R1 before: one paid event, nothing upcoming', before.join() === '2026-03-10:PAID' && upBefore.length === 0, `${before} up=${upBefore}`);
await api.patch(`/recurring/${paid.id}`, { dayOfMonth: 20 });
const r1cal = await cal(paid, '2026-03'), r1up = await upcoming(paid);
const r1rows = (await charges(paid)).nextCharges.map((c) => `${c.dueDate}:${c.status}`);
console.log(`R1 paid -> day 20: calendar March=${r1cal} | dashboard upcoming=${r1up} | open charge rows=${r1rows}`);

console.log('--- R1 dismissed, then the day changes');
const dis = await mkRule('R1 descartada');
await api.post(`/recurring/charges/${await chargeOn(dis, '2026-03-10')}/dismiss`, { reason: 'nao vai chegar' });
await api.patch(`/recurring/${dis.id}`, { dayOfMonth: 5 });
const r1d = await cal(dis, '2026-03'), r1dup = await upcoming(dis);
console.log(`R1 dismissed -> day 5: calendar March=${r1d} | dashboard upcoming=${r1dup}`);

console.log('--- R3 move the day into the past (set up on 03-03, edit on 03-15)');
const past = await mkRule('R3 passado', { dayOfMonth: 20 });
const futureCtl = await mkRule('R3 controlo', { dayOfMonth: 20 });
const lateMove = await mkRule('Extra atrasada adiada', { dayOfMonth: 10 });
await setToday(api, '2026-03-15');
const r3before = await cal(past, '2026-03');
control('R3 before: March charge on the 20th', r3before.join() === '2026-03-20:FORECAST(actionable)', `${r3before}`);
await api.patch(`/recurring/${past.id}`, { dayOfMonth: 5 });
await api.patch(`/recurring/${futureCtl.id}`, { dayOfMonth: 25 });
const ctl = await cal(futureCtl, '2026-03');
control('R3 control: future day moves the March charge', ctl.join() === '2026-03-25:FORECAST(actionable)', `${ctl}`);
const r3cal = await cal(past, '2026-03'), r3up = await upcoming(past);
const r3rows = (await charges(past)).nextCharges.map((c) => `${c.dueDate}:${c.status}`);
console.log(`R3 day 20 -> 5: calendar March=[${r3cal}] upcoming=[${r3up}] next rows=${r3rows}`);
// Related: an unpaid, already overdue charge plus a later day gives two charges for one month.
await api.patch(`/recurring/${lateMove.id}`, { dayOfMonth: 25 });
console.log(`Related: overdue 10th unpaid, day -> 25: calendar March=${await cal(lateMove, '2026-03')}`);

console.log('\n--- R1 phantom once its date has passed (today 03-25)');
await setToday(api, '2026-03-25');
console.log(`R1 paid rule, calendar March now=${await cal(paid, '2026-03')}`);

console.log('\n--- R2 pause / reactivate with overdue unpaid charges');
await setToday(api, '2026-03-03');
const paused = await mkRule('R2 pausa', { dayOfMonth: 5 });
const flagged = await mkRule('R2 controlo MISSING', { dayOfMonth: 5, toleranceDays: 0 });
await setToday(api, '2026-03-08'); // 03-05 overdue, inside the 5 day tolerance of `paused`
await api.post('/inbox/run-checks'); // flags only `flagged` (tolerance 0)
await setToday(api, '2026-05-20'); // 03-05, 04-05, 05-05 unpaid; no further check run for `paused`
const past3 = async (rule) => (await api.get('/calendar?from=2026-03-01&to=2026-05-19')).events.filter((e) => e.id.startsWith(`recurring:${rule.id}:`)).map((e) => `${e.date}:${e.status}`);
const p0 = await past3(paused), f0 = await past3(flagged);
console.log(`before pause: paused-rule=${p0} | control=${f0}`);
for (const rule of [paused, flagged]) await api.patch(`/recurring/${rule.id}`, { isActive: false });
const p1 = await past3(paused), f1 = await past3(flagged);
console.log(`while paused: paused-rule=[${p1}] | control=[${f1}]`);
for (const rule of [paused, flagged]) await api.patch(`/recurring/${rule.id}`, { isActive: true });
const p2 = await past3(paused);
const checks = await api.post('/inbox/run-checks');
console.log(`after reactivate: paused-rule=[${p2}] run-checks=${JSON.stringify(checks)}`);
control('R2 control: a charge already flagged MISSING survives', f1.some((e) => e.startsWith('2026-03-05')), `${f1}`);

console.log('\n--- R5 long stop');
await setToday(api, '2026-01-03');
const short = await mkRule('R5 controlo 3 meses', { startDate: '2026-01-01' });
const long = await mkRule('R5 parada longa', { startDate: '2026-01-01' });
const weekly = await mkRule('R5 semanal', { frequency: 'WEEKLY', dayOfMonth: undefined, startDate: '2026-01-05', expectedAmount: '5.00' });
const monthsOf = async (rule, to) => (await api.get(`/calendar?from=2026-01-01&to=${to}`)).events.filter((e) => e.id.startsWith(`recurring:${rule.id}:`)).map((e) => e.date);
await setToday(api, '2026-04-03');
await api.post(`/recurring/${short.id}/generate`);
const s = (await monthsOf(short, '2026-03-31')).concat((await api.get('/calendar?from=2026-04-01&to=2026-09-30')).events.filter((e) => e.id.startsWith(`recurring:${short.id}:`)).map((e) => e.date));
control('R5 control: 3-month stop leaves no gap', ['01', '02', '03', '04', '05', '06', '07', '08', '09'].every((m) => s.includes(`2026-${m}-10`)), s.join());
await setToday(api, '2026-10-03');
await api.post(`/recurring/${long.id}/generate`);
await api.post(`/recurring/${weekly.id}/generate`);
const l = await monthsOf(long, '2026-12-31');
const gap = ['07', '08', '09'].filter((m) => !l.includes(`2026-${m}-10`));
console.log(`long stop 01-03 -> 10-03: calendar dates=${l}`);
const w = await monthsOf(weekly, '2026-10-31');
console.log(`weekly: ${w.length} events; last before gap/first after=${w.slice(5, 8)}`);
await api.post('/inbox/run-checks');
const missing = (await api.get('/inbox')).filter((i) => i.title.startsWith('R5 parada longa')).map((i) => i.description);
console.log(`missing alerts for the long rule: ${missing.length} :: ${missing.join(' | ')}`);

verdicts([
  ['R1', r1cal.some((e) => e.startsWith('2026-03-20:FORECAST')) && r1up.length === 1, `March paid yet shows ${r1cal}; dashboard asks ${r1up}`],
  ['R2', p0.some((e) => e.startsWith('2026-03-05')) && p2.length === 0, `overdue before=${p0.length}, after pause+reactivate=${p2.length}`],
  ['R3', r3cal.length === 0, `March events after 20->5: [${r3cal}]`],
  ['R5', gap.length > 0, `months never created: ${gap.join(',')}`],
]);
