// Controlled clock. Household zones: Europe/Lisbon (default) and America/Sao_Paulo (set in my own DB:
// the product has no route to set a household zone). Run against two API processes whose TZ differs from both.
import { household, sql, setClock, recorder } from './lib.mjs';
const R = recorder(`11-time-${new URL(process.env.BASE ?? 'http://127.0.0.1:3347').port}`);
// own oracle: civil date per zone, hand-coded rules (SP has no DST since 2019; EU DST: last Sunday Mar/Oct 01:00Z)
const lastSunday = (y, m) => { const d = new Date(Date.UTC(y, m, 0)); return d.getUTCDate() - d.getUTCDay(); };
function civil(zone, instant) {
  const t = Date.parse(instant); const y = new Date(t).getUTCFullYear();
  let off = -3;
  if (zone === 'Europe/Lisbon') off = t >= Date.UTC(y, 2, lastSunday(y, 3), 1) && t < Date.UTC(y, 9, lastSunday(y, 10), 1) ? 1 : 0;
  return new Date(t + off * 3600000).toISOString().slice(0, 10);
}
const prevDay = (d, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10);
const instants = [
  ['month change Feb/Mar (common year)', '2027-03-01T01:30:00Z'],
  ['ten minutes before midnight, winter (23:59:59 crossed midnight during setup: harness artefact)', '2027-02-28T23:50:00Z'],
  ['DST spring eve (Lisbon still WET)', '2027-03-27T23:30:00Z'],
  ['DST spring, Lisbon 00:30 next day', '2027-03-28T23:30:00Z'],
  ['DST autumn, Lisbon 00:30 WEST', '2027-10-30T23:30:00Z'],
  ['DST autumn, after change', '2027-10-31T23:30:00Z'],
  ['month change in summer, UTC still previous month', '2027-06-30T23:30:00Z'],
  ['year change', '2028-01-01T02:30:00Z'],
  ['leap day evening', '2028-02-29T23:30:00Z'],
  ['after leap day', '2028-03-01T02:30:00Z'],
];
for (const zone of ['Europe/Lisbon', 'America/Sao_Paulo']) {
  R.section(`household ${zone}`);
  for (const [label, instant] of instants) {
    setClock(instant);
    const currency = zone === 'Europe/Lisbon' ? 'EUR' : 'BRL';
    const h = await household({ currency, timezone: zone }); await h.relogin();
    const today = civil(zone, instant);
    const month = today.slice(0, 7);
    const bank = await h.account('Banco', { currency, openingBalanceDate: undefined });
    const got = {};
    got.calendarToday = (await h.get(`/calendar?from=${today}&to=${today}`)).today;
    got.accountOpeningDefault = sql(`select "openingBalanceDate" from financial_accounts where id='${bank}'`)[0][0];
    got.dashboardMonth = (await h.get('/dashboard/summary')).period.from.slice(0, 7);
    got.benefitReportMonth = (await h.get('/benefit-cards/report')).period.from.slice(0, 7);
    got.benefitOverviewMonth = (await h.get('/benefit-cards')).period.from.slice(0, 7);
    const monthly = await h.api.get('/reports/monthly');
    got.reportDefault = monthly.status === 200 ? 'ok' : `HTTP ${monthly.status}`;
    // due yesterday / due today: overdue only the former
    const prov = (await h.post('/providers', { name: 'P' })).id;
    const mk = (due) => h.post('/bills', { providerId: prov, periodStart: prevDay(due, 5), periodEnd: due, issueDate: due, dueDate: due, totalAmount: '10.00', currency });
    const by = await mk(prevDay(today)), bt = await mk(today);
    const ev = (await h.get(`/calendar?from=${prevDay(today)}&to=${today}`)).events;
    got.billYesterday = ev.find((e) => e.id === `bill:${by.id}`)?.status;
    got.billToday = ev.find((e) => e.id === `bill:${bt.id}`)?.status;
    // recurrence generation: today's occurrence is still expected, yesterday's is not generated
    const rule = (await h.post('/recurring', { name: 'r', categoryId: h.expCat, expectedAmount: '5.00', currency, frequency: 'WEEKLY', startDate: prevDay(today, 14) })).id;
    got.firstWeeklyCharge = sql(`select min("dueDate") from expected_charges where "ruleId"='${rule}'`)[0][0];
    // dashboard 30-day window starts at the household's today
    await h.post('/calendar/events', { title: 'ontem', startDate: prevDay(today), amount: '1.00', currency });
    await h.post('/calendar/events', { title: 'hoje', startDate: today, amount: '2.00', currency });
    await h.post('/calendar/events', { title: 'dia30', startDate: prevDay(today, -30), amount: '3.00', currency });
    await h.post('/calendar/events', { title: 'dia31', startDate: prevDay(today, -31), amount: '4.00', currency });
    got.upcomingManual = (await h.get('/dashboard/summary')).upcoming.items.filter((i) => i.kind === 'MANUAL').map((i) => i.label).sort().join(',');
    // price change without a date starts "today" of the household
    const c = (await h.post('/contracts', { providerId: prov, name: 'c', currency, startDate: '2026-01-01', contractedAmount: '10.00' })).id;
    await h.api.patch(`/contracts/${c}`, { contractedAmount: '11.00' });
    got.priceFrom = sql(`select max("effectiveFrom") from contract_price_versions where "contractId"='${c}'`)[0][0];
    got.pastPriceNeedsConfirm = (await h.api.patch(`/contracts/${c}`, { contractedAmount: '12.00', priceEffectiveFrom: prevDay(today) })).status;
    const want = { calendarToday: today, accountOpeningDefault: today, dashboardMonth: month, benefitReportMonth: month, benefitOverviewMonth: month, reportDefault: 'ok', billYesterday: 'OVERDUE', billToday: 'CONFIRMED', firstWeeklyCharge: today, upcomingManual: 'dia30,hoje', priceFrom: today, pastPriceNeedsConfirm: 400 };
    R.check(`${label} ${instant} -> today ${today}`, want, got);
  }
}
R.section('effective date vs creation timestamp; month boundaries; EUR and BRL never added');
setClock('2027-05-15T12:00:00Z');
const h = await household(); await h.relogin();
const eur = await h.account('EUR'), brl = await h.account('BRL', { currency: 'BRL' });
const exp = (acc, amount, date, currency = 'EUR') => h.post('/transactions/expense', { accountId: acc, categoryId: h.expCat, amount, currency, date, description: `${date} ${amount}` });
await exp(eur, '1.00', '2027-01-31'); await exp(eur, '2.00', '2027-02-01'); await exp(eur, '4.00', '2027-02-28'); await exp(eur, '8.00', '2027-03-01'); await exp(brl, '100.00', '2027-02-28', 'BRL');
for (const [m, want] of [['2027-01', '1.000000'], ['2027-02', '6.000000'], ['2027-03', '8.000000']]) {
  const rep = await h.get(`/reports/monthly?month=${m}-15`);
  const bud = await h.get(`/budgets/status?month=${m}-15`);
  const dash = await h.get(`/dashboard/summary?month=${m}-15`);
  R.check(`${m}: report/budget/dashboard EUR`, [want, want, want], [rep.byCurrency.find((c) => c.currency === 'EUR').expenses, bud.byCurrency.find((c) => c.currency === 'EUR').totals.totalSpent, dash.month.expense]);
  if (m === '2027-02') R.check('BRL apart in the three', ['100.000000', '100.000000', '100.000000'], [rep.byCurrency.find((c) => c.currency === 'BRL').expenses, bud.byCurrency.find((c) => c.currency === 'BRL').totals.totalSpent, dash.month.byCurrency.find((c) => c.currency === 'BRL').expense]);
}
R.check('created in May, reported only by effective date (May empty)', '0.000000', (await h.get('/reports/monthly?month=2027-05-01')).expenses);
R.section('month parameter written with a time or offset');
for (const m of ['2027-03-01', '2027-03-01T00:00:00Z', '2027-03-01T00:00:00+01:00']) { const x = await h.api.get(`/reports/monthly?month=${encodeURIComponent(m)}`); R.log(`  month=${m} -> ${x.status} expenses ${x.json?.expenses} (${x.json?.expenses === '8.000000' ? 'March' : x.json?.expenses === '6.000000' ? 'February' : '?'})`); }
for (const m of ['2027-W10', '2027-02-30']) { const x = await h.api.get(`/reports/monthly?month=${m}`); R.log(`  month=${m} -> ${x.status} ${x.json?.detail?.slice(0, 80) ?? x.json?.expenses}`); }
setClock('');
R.done();
