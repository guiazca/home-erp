// Long-running recurrences under a controlled clock: month by month Jan 2027 .. Mar 2029.
import { household, sql, setClock, dim, iso, ymAdd, recorder } from './lib.mjs';
const R = recorder('08-recurrence-long');
setClock('2027-01-01T12:00:00Z');
const h = await household(); await h.relogin();
const bank = await h.account('Banco', { openingBalance: '100000' });
const mk = async (name, extra) => (await h.post('/recurring', { name, categoryId: h.expCat, accountId: bank, expectedAmount: '10.00', currency: 'EUR', ...extra })).id;
const specs = [
  { name: 'dia29', frequency: 'MONTHLY', dayOfMonth: 29, startDate: '2027-01-01' },
  { name: 'dia30', frequency: 'MONTHLY', dayOfMonth: 30, startDate: '2027-01-01' },
  { name: 'dia31', frequency: 'MONTHLY', dayOfMonth: 31, startDate: '2027-01-01' },
  { name: 'dia31-implicito', frequency: 'MONTHLY', startDate: '2027-01-31' },
  { name: 'semanal', frequency: 'WEEKLY', startDate: '2027-01-04' },
  { name: 'quinzenal', frequency: 'BIWEEKLY', startDate: '2027-01-04' },
  { name: 'bimestral31', frequency: 'BIMONTHLY', dayOfMonth: 31, startDate: '2027-01-31' },
  { name: 'trimestral30', frequency: 'QUARTERLY', dayOfMonth: 30, startDate: '2027-11-30' },
  { name: 'semestral31', frequency: 'SEMIANNUAL', dayOfMonth: 31, startDate: '2027-08-31' },
  { name: 'anual-29fev', frequency: 'ANNUAL', startDate: '2028-02-29' },
];
for (const s of specs) s.id = await mk(s.name, s);
const END = '2029-03-31';
function oracle(s) {
  const out = [];
  const startDay = s.dayOfMonth ?? Number(s.startDate.slice(8));
  if (s.frequency === 'WEEKLY' || s.frequency === 'BIWEEKLY') {
    const step = s.frequency === 'WEEKLY' ? 7 : 14;
    for (let t = Date.parse(s.startDate + 'T00:00:00Z'); ; t += step * 86400000) { const d = new Date(t).toISOString().slice(0, 10); if (d > END) break; out.push(d); }
  } else {
    const step = { MONTHLY: 1, BIMONTHLY: 2, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12 }[s.frequency];
    let [y, m] = s.startDate.split('-').map(Number);
    for (;;) { const d = iso(y, m, Math.min(startDay, dim(y, m))); if (d > END) break; if (d >= s.startDate) out.push(d); [y, m] = ymAdd(y, m, step); }
  }
  return out;
}
// the user opens the ERP on the 1st and 15th: generation runs (endpoint = what the 6-hourly top-up does)
for (let [y, m] = [2027, 1]; y < 2029 || (y === 2029 && m <= 3); [y, m] = ymAdd(y, m, 1)) {
  for (const day of [1, 15]) {
    setClock(`${iso(y, m, day)}T12:00:00Z`); await h.relogin();
    for (const s of specs) await h.post(`/recurring/${s.id}/generate`);
  }
}
for (const s of specs) {
  const got = sql(`select "dueDate" from expected_charges where "ruleId"='${s.id}' and "dueDate"<='${END}' order by 1`).map((x) => x[0]);
  const want = oracle(s);
  R.check(`${s.name}: ${want.length} charges, exactly the oracle dates`, want, got, true);
  R.log(`  ${s.name}: ${got.length} materialised; sample ${got.filter((d) => /-(02|04)-/.test(d)).slice(0, 4).join(' ')}`);
}
R.section('calendar shows each occurrence exactly once (year 2028, leap)');
setClock('2029-03-31T12:00:00Z'); await h.relogin();
const events = (await h.get('/calendar?from=2028-01-01&to=2028-12-31')).events.filter((e) => e.source === 'RECURRING');
for (const s of specs) R.check(`calendar 2028 ${s.name}`, oracle(s).filter((d) => d.startsWith('2028')), events.filter((e) => e.title === s.name).map((e) => e.date), true);
R.section('future years computed without writing');
const before = sql(`select count(*) from expected_charges`)[0][0];
const fut = (await h.get('/calendar?from=2032-01-01&to=2032-12-31')).events.filter((e) => e.source === 'RECURRING');
R.check('2032 (leap): dia31 has 12 month-end dates', Array.from({ length: 12 }, (_, i) => iso(2032, i + 1, dim(2032, i + 1))), fut.filter((e) => e.title === 'dia31').map((e) => e.date));
R.check('2032 anual-29fev is 29 Feb', ['2032-02-29'], fut.filter((e) => e.title === 'anual-29fev').map((e) => e.date));
R.check('reading created nothing', before, sql(`select count(*) from expected_charges`)[0][0]);

R.section('API down for a long period: periods in the gap');
setClock('2027-01-01T12:00:00Z'); const g = await household(); await g.relogin();
const acc = await g.account('B');
const gid = (await g.post('/recurring', { name: 'renda', categoryId: g.expCat, accountId: acc, expectedAmount: '500.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 8, startDate: '2027-01-01' })).id;
setClock('2027-10-20T12:00:00Z'); await g.relogin();
await g.post(`/recurring/${gid}/generate`); await g.post('/inbox/run-checks');
const rows = sql(`select "dueDate", status from expected_charges where "ruleId"='${gid}' order by 1`).map((x) => x.join(':'));
R.log('  charges after 9.5 months without the process: ' + rows.join(' '));
const gc = (await g.get('/calendar?from=2027-07-01&to=2027-10-31')).events.filter((e) => e.source === 'RECURRING').map((e) => `${e.date}:${e.status}`);
R.log('  calendar Jul..Oct: ' + gc.join(' '));
R.check('rent of Jul/Aug/Sep/Oct appear somewhere (calendar)', 4, gc.length);
setClock('');
R.done();
