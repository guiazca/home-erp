#!/usr/bin/env node
// node reconcile.mjs --base URL --state <out>/state.json [--container home-erp-qa-finance-pg --db fin1] [--out report.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { createClient, PASSWORD, monthsRange, addDaysIso, stats } from './lib/base.mjs';
import { Book, reviver } from './lib/oracle.mjs';
import * as C from './lib/checks.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((p) => { const [k, ...v] = p.trim().split(' '); return [k, v.join(' ')]; }));
const BASE = args.base ?? 'http://127.0.0.1:3342';
const state = JSON.parse(readFileSync(args.state, 'utf8'), reviver);
const rep = new C.Report();
const timings = {};
const t0 = Date.now();
if (args.container) C.dbInvariants(rep, args.container, args.db);

async function timed(name, fn) {
  const s = performance.now();
  try { return await fn(); } catch (e) { rep.eq(`harness-error.${name}`, name, 'no error', String(e.message).slice(0, 300)); }
  finally { (timings[name] ??= []).push(performance.now() - s); }
}

for (const h of state.households) {
  const api = createClient(BASE);
  const me = await api.ok('POST', '/auth/login', { email: h.email, password: PASSWORD });
  const w = { key: h.key, api, householdId: me.household.id, book: Book.fromJSON(h.book) };
  if (args.container) C.dbBalances(rep, args.container, args.db, w);
  const months = state.months;
  const allMonths = [...months, '2026-12', '2027-01'];
  const holders = [...w.book.people.keys()];
  await timed('list', () => C.transactionList(rep, w, { limit: 200 }));
  await timed('accounts', () => C.accounts(rep, w));
  await timed('cards', () => C.cards(rep, w));
  for (const ym of allMonths) {
    await timed('monthly', () => C.monthly(rep, w, ym));
    await timed('dashboardMonth', () => C.dashboardMonth(rep, w, ym));
    await timed('budgets', () => C.budgets(rep, w, ym));
    await timed('balancesReport', () => C.balancesReport(rep, w, ym));
    await timed('benefitReport', () => C.benefitReport(rep, w, ym));
  }
  // person views: every person on every month
  for (const holder of holders) for (const ym of months) await timed('monthlyPerson', () => C.monthly(rep, w, ym, holder));
  for (const holder of holders) for (const ym of months.filter((_, i) => i % 6 === 5)) await timed('balancesPerson', () => C.balancesReport(rep, w, ym, holder));
  const years = [...new Set(months.map((m) => +m.slice(0, 4)))];
  for (const year of [...years, 2027]) await timed('annual', () => C.annual(rep, w, year, months));
  for (const year of years) await timed('exports', () => C.exports_(rep, w, `${year}-01-01`, `${year}-12-31`));
  await timed('exportsMonth', () => C.exports_(rep, w, '2026-02-01', '2026-02-28'));
  // calendar in <= 400 day windows over the whole period plus the future
  let from = `${months[0]}-01`;
  while (from < '2028-06-01') {
    const to = addDaysIso(from, 364);
    await timed('calendar', () => C.calendar(rep, w, from, to, state.today));
    from = addDaysIso(to, 1);
  }
  await timed('upcoming', () => C.dashboardUpcoming(rep, w, state.today));
  await timed('refundDetails', () => C.refundDetails(rep, w));
  process.stdout.write(`[${h.key}] reconciled, assertions so far ${rep.assertions}, failed checks ${rep.fail.size}\n`);
}

const perf = Object.fromEntries(Object.entries(timings).map(([k, v]) => { v.sort((a, b) => a - b); return [k, { n: v.length, p50ms: Math.round(v[v.length >> 1]), maxMs: Math.round(v.at(-1)) }]; }));
const out = { base: BASE, seed: state.seed, scale: state.scale, seconds: (Date.now() - t0) / 1000, requests: stats.requests, server5xx: stats.server5xx.slice(0, 10), server5xxCount: stats.server5xx.length, perf, ...rep.summary() };
writeFileSync(args.out ?? args.state.replace('state.json', 'reconcile.json'), JSON.stringify(out, null, 2));
console.log(`assertions=${out.assertions} failedChecks=${Object.keys(out.failedChecks).length} 5xx=${out.server5xxCount} ${out.seconds}s`);
for (const [k, v] of Object.entries(out.failedChecks)) console.log(`FAIL ${k}: ${v.count}/${out.perCheck[k].n}  e.g. ${JSON.stringify(v.samples[0]).slice(0, 500)}`);
console.log(JSON.stringify(perf));
