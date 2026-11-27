#!/usr/bin/env node
// Targeted deterministic scenarios with hand-computed expectations.
//   node scenarios.mjs --base URL --container <pg> --db <db>
// Direct DB write used ONLY to change households.timezone (the API has no route for it).
import { createClient, PASSWORD, D, S, addDaysIso, sum } from './lib/base.mjs';
import { World } from './lib/world.mjs';
import * as C from './lib/checks.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((p) => { const [k, ...v] = p.trim().split(' '); return [k, v.join(' ')]; }));
const BASE = args.base ?? 'http://127.0.0.1:3342';
const rep = new C.Report();
const eq = (n, e, a) => { const ok = rep.eq(n, n, e, a); console.log(`${ok ? 'ok   ' : 'FAIL '} ${n}${ok ? ` -> ${JSON.stringify(a)}` : `\n      expected ${JSON.stringify(e)}\n      actual   ${JSON.stringify(a)}`}`); };
const m = (s) => (s === null || s === undefined ? s : S(D(s)));
const TODAY = new Date().toISOString().slice(0, 10);
let n = 0;
async function world(name) { const w = new World(BASE, name); await w.register({ email: `qa-sc-${name}-${process.pid}-${++n}@exemplo.local`, baseCurrency: 'EUR', name: 'Cenario Ficticio' }); return w; }
const status = async (w, method, path, body) => (await w.api.raw(method, path, body)).status;

// ---------------------------------------------------------------- S1 archived accounts refuse every write path
console.log('\nS1 archived accounts / cards');
{
  const w = await world('arch');
  await w.account('a', { name: 'A', currency: 'EUR', opening: '100' });
  await w.account('z', { name: 'Z', currency: 'EUR', opening: '50' });
  await w.card('k', { name: 'K', currency: 'EUR', closingDay: 20, dueDay: 1 });
  await w.benefit('b', { name: 'B', currency: 'EUR', opening: '30' });
  await w.expense({ card: 'k', cat: 'Outros / Diversos', amount: '40.00', date: '2026-03-05' });
  const old = await w.expense({ acc: 'z', cat: 'Outros / Diversos', amount: '5.00', date: '2026-03-05' });
  const purchase = await w.purchase('b', { amount: '10.00', date: '2026-03-05', cat: 'Outros / Diversos' });
  for (const k of ['z', 'k:acct', 'b']) await w.setArchived(k, true);
  const A = w.acc('a').id, Z = w.acc('z').id, K = w.book.cards.get('k').id, KA = w.acc('k:acct').id, B = w.acc('b').id;
  const E = w.cat('Outros / Diversos'), I = w.cat('Rendimentos / Juros');
  const d = '2026-03-06';
  const cases = [
    ['expense on archived account', 'POST', '/transactions/expense', { accountId: Z, categoryId: E, amount: '1', currency: 'EUR', date: d, description: 'x' }],
    ['income on archived account', 'POST', '/transactions/income', { accountId: Z, categoryId: I, amount: '1', currency: 'EUR', date: d, description: 'x' }],
    ['transfer from archived', 'POST', '/transactions/transfer', { fromAccountId: Z, toAccountId: A, amount: '1', currency: 'EUR', date: d, description: 'x' }],
    ['transfer to archived', 'POST', '/transactions/transfer', { fromAccountId: A, toAccountId: Z, amount: '1', currency: 'EUR', date: d, description: 'x' }],
    ['card purchase on archived card', 'POST', '/transactions/expense', { cardId: K, categoryId: E, amount: '1', currency: 'EUR', date: d, description: 'x' }],
    ['expense on archived card account', 'POST', '/transactions/expense', { accountId: KA, categoryId: E, amount: '1', currency: 'EUR', date: d, description: 'x' }],
    ['installments on archived card', 'POST', '/transactions/installment-purchase', { cardId: K, categoryId: E, totalAmount: '10', installmentCount: 2, currency: 'EUR', purchaseDate: d, description: 'x' }],
    ['card refund on archived card', 'POST', '/transactions/card-refund', { cardId: K, categoryId: I, amount: '1', date: d, description: 'x', idempotencyKey: 'sc-arch-refund-1' }],
    ['card payment FROM archived account', 'POST', '/transactions/card-payment', { cardId: K, fromAccountId: Z, amount: '1', date: d }],
    ['top-up on archived benefit', 'POST', `/benefit-cards/${B}/top-ups`, { amount: '1', date: d }],
    ['purchase on archived benefit', 'POST', `/benefit-cards/${B}/purchases`, { amount: '1', date: d, description: 'x', categoryId: E }],
    ['reversal on archived benefit', 'POST', `/benefit-cards/${B}/purchases/${w.book.txs.get(purchase).id}/reversals`, { amount: '1', date: d }],
  ];
  for (const [label, method, path, body] of cases) eq(`S1 ${label} refused`, 400, await status(w, method, path, body));
  await w.pay({ card: 'k', from: 'a', amount: '40.00', date: '2026-03-25' });
  eq('S1 archived card can still be paid: debt', '0.000000', m((await w.api.ok('GET', '/cards')).find((c) => c.id === K).currentDebt));
  await C.accounts(rep, w);
  for (const k of ['z', 'k:acct', 'b']) await w.setArchived(k, false);
  await w.expense({ acc: 'z', cat: 'Outros / Diversos', amount: '1.00', date: d });
  await C.accounts(rep, w); await C.cards(rep, w);
  eq('S1 balance of reactivated account (50 - 5 - 1)', '44.000000', m((await w.api.ok('GET', '/accounts')).find((x) => x.id === Z).balance));
  void old;
}

// ---------------------------------------------------------------- S2 return of a 12x purchase spanning two years
console.log('\nS2 full return of an installment purchase');
{
  const w = await world('ret');
  await w.account('a', { name: 'A', currency: 'EUR', opening: '5000' });
  await w.card('k', { name: 'K', currency: 'EUR', closingDay: 20, dueDay: 1 });
  const keys = await w.installments({ card: 'k', cat: 'Compras / Eletrónica', total: '1000.00', count: 12, date: '2025-08-10' });
  const first = await w.cardRefund({ card: 'k', cat: 'Rendimentos / Reembolsos', amount: '1000.00', date: '2025-10-02', purchase: keys[0] });
  const detail = await w.api.ok('GET', `/transactions/${w.book.txs.get(first).id}/refunds`);
  eq('S2 card-refund naming one installment links only that installment', ['83.330000', '916.670000'], [m(detail.linked), m(detail.unidentified)]);
  const rest = [];
  for (const k of keys.slice(1)) rest.push([k, S(w.book.eligible(k))]);
  for (const k of keys.slice(1)) await w.resolveId(k);
  await w.link(first, rest);
  for (const ym of ['2025-09', '2025-10', '2025-11', '2026-08']) { await C.monthly(rep, w, ym); await C.budgets(rep, w, ym); await C.dashboardMonth(rep, w, ym); }
  await C.cards(rep, w); await C.annual(rep, w, 2025); await C.annual(rep, w, 2026);
  const oct = await w.api.ok('GET', '/reports/monthly?month=2025-10-01');
  eq('S2 Oct 2025: installment 83.33 - refund 1000.00 => net expenses', '-916.670000', m(oct.expenses));
  eq('S2 Oct 2025: refunded credit is not income', '0.000000', m(oct.income));
  const y25 = await w.api.ok('GET', '/reports/annual?year=2025'), y26 = await w.api.ok('GET', '/reports/annual?year=2026');
  eq('S2 2025 + 2026 net expense of a fully returned purchase', '0.000000', S(D(y25.expenses) + D(y26.expenses)));
  eq('S2 card debt after full return', '0.000000', m((await w.api.ok('GET', '/cards'))[0].currentDebt));
  const st = await w.api.ok('GET', `/cards/${w.book.cards.get('k').id}/statements`);
  eq('S2 no statement still asks for money after full return', '0.000000', S(sum(st.map((s) => D(s.outstanding)))));
}

// ---------------------------------------------------------------- S3 contract price versions (D13)
console.log('\nS3 contract price history');
{
  const w = await world('ctr');
  const prov = (await w.api.ok('POST', '/providers', { name: 'Net Ficticia' })).id;
  const cid = (await w.api.ok('POST', '/contracts', { providerId: prov, name: 'Fibra', contractedAmount: '40.00', discountAmount: '10.00', promoEndsOn: '2024-06-30', currency: 'EUR', startDate: '2024-01-01', toleranceAmount: '0.00' })).id;
  const bill = async (ym, total) => (await w.api.ok('POST', '/bills', { providerId: prov, contractId: cid, periodStart: `${ym}-01`, periodEnd: `${ym}-28`, issueDate: `${ym}-28`, dueDate: `${ym}-28`, totalAmount: total, currency: 'EUR' })).id;
  const ids = { '2024-03': await bill('2024-03', '30.00'), '2024-07': await bill('2024-07', '40.00'), '2025-03': await bill('2025-03', '40.00') };
  eq('S3 refused: past price without confirmation', 400, await status(w, 'PATCH', `/contracts/${cid}`, { contractedAmount: '45.00', priceEffectiveFrom: '2025-01-01' }));
  await w.api.ok('PATCH', `/contracts/${cid}`, { contractedAmount: '45.00', discountAmount: null, promoEndsOn: null, priceEffectiveFrom: '2025-01-01', confirmPastPrice: true });
  ids['2025-04'] = await bill('2025-04', '45.00');
  const expected = {};
  for (const [ym, id] of Object.entries(ids)) {
    const a = await w.api.ok('GET', `/bills/${id}/audit`);
    expected[ym] = JSON.stringify(a);
  }
  const alerts = (await w.api.ok('GET', '/inbox')).filter((i) => i.evidence).map((i) => i.description);
  const mentions = (ym) => JSON.parse(expected[ym]);
  const findings = Object.fromEntries(Object.keys(ids).map((ym) => [ym, (mentions(ym).findings ?? mentions(ym).divergences ?? mentions(ym).issues ?? []).map((f) => f.type)]));
  console.log('      audit response keys:', Object.keys(mentions('2024-03')).join(','));
  console.log('      findings per bill:', JSON.stringify(findings));
  eq('S3 bill before change still matches old price with discount (no contract mismatch)', false, findings['2024-03'].includes('CONTRACT_MISMATCH'));
  eq('S3 bill after discount ended matches 40.00', false, findings['2024-07'].includes('CONTRACT_MISMATCH'));
  eq('S3 2025-03 bill at 40.00 vs new price 45.00 flagged', true, findings['2025-03'].includes('CONTRACT_MISMATCH'));
  eq('S3 2025-04 bill matches new price', false, findings['2025-04'].includes('CONTRACT_MISMATCH'));
  void alerts;
}

// ---------------------------------------------------------------- S4 recurring: match, cancel releases, dismiss, bill supersedes
console.log('\nS4 recurring charges and calendar');
{
  const w = await world('rec');
  await w.account('a', { name: 'A', currency: 'EUR', opening: '1000' });
  await w.api.ok('POST', '/recurring', { name: 'Ginasio', expectedAmount: '30.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 31, startDate: '2026-01-31', categoryId: w.cat('Assinaturas / Ginásio'), accountId: w.acc('a').id });
  const list = await w.api.ok('GET', '/recurring');
  const first = list[0].nextCharges[0];
  eq('S4 first materialised charge is the end of the current month', '2026-11-30', first.dueDate);
  const cal = async () => (await w.api.ok('GET', '/calendar?from=2026-11-01&to=2027-10-31'));
  let c = await cal();
  let rec = c.events.filter((e) => e.source === 'RECURRING');
  eq('S4 one occurrence per month for 12 months, on the last day', ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30', '2027-07-31', '2027-08-31', '2027-09-30', '2027-10-31'], rec.map((e) => e.date));
  eq('S4 calendar total = 12 x 30', [{ currency: 'EUR', toPay: '360.000000', withoutAmount: 0 }], c.totalsByCurrency);
  const pay = await w.expense({ acc: 'a', cat: 'Assinaturas / Ginásio', amount: '30.00', date: '2026-11-26' });
  await w.api.ok('POST', `/recurring/charges/${first.id}/match`, { transactionId: w.book.txs.get(pay).id });
  c = await cal();
  eq('S4 matched occurrence leaves the total', '330.000000', m(c.totalsByCurrency[0].toPay));
  await w.cancel(pay);
  c = await cal();
  eq('S4 cancelling the payment re-opens the charge', '360.000000', m(c.totalsByCurrency[0].toPay));
  await w.api.ok('POST', `/recurring/charges/${first.id}/dismiss`, { reason: 'nao vai chegar' });
  c = await cal();
  eq('S4 dismissed charge leaves the total', '330.000000', m(c.totalsByCurrency[0].toPay));
  const dash = await w.api.ok('GET', '/dashboard/summary');
  eq('S4 dashboard 30-day total excludes dismissed (only nothing left until 26 Dec)', {}, dash.upcoming.totalByCurrency);
}

// ---------------------------------------------------------------- S5 manual events: weekly, biweekly, annual 29 Feb
console.log('\nS5 calendar recurrence edges');
{
  const w = await world('cal');
  await w.manualEvent({ title: 'anual 29 fev', startDate: '2024-02-29', frequency: 'ANNUAL', amount: '1.00', currency: 'EUR' });
  const get = async (from, to) => (await w.api.ok('GET', `/calendar?from=${from}&to=${to}`)).events.map((e) => e.date);
  eq('S5 29 Feb yearly falls on 28 in common years', ['2025-02-28'], await get('2025-01-01', '2025-12-31'));
  eq('S5 29 Feb returns in leap year', ['2028-02-29'], await get('2028-01-01', '2028-12-31'));
  const w2 = await world('cal2');
  await w2.manualEvent({ title: 'quinzenal', startDate: '2025-12-29', frequency: 'BIWEEKLY', amount: '2.00', currency: 'BRL', endDate: '2026-02-09' });
  eq('S5 biweekly across year end, inclusive end date', ['2025-12-29', '2026-01-12', '2026-01-26', '2026-02-09'], (await w2.api.ok('GET', '/calendar?from=2025-12-01&to=2026-03-31')).events.map((e) => e.date));
}

// ---------------------------------------------------------------- S6 household time zone decides "today"
console.log('\nS6 household time zone month boundary (timezone set directly in the DB: no API route)');
if (args.container) {
  const w = await world('tz');
  await w.account('a', { name: 'A', currency: 'EUR', opening: '0' });
  const now = new Date();
  for (const tz of ['Etc/GMT-14', 'Etc/GMT+12', 'America/Sao_Paulo', 'Europe/Lisbon']) {
    C.psql(args.container, args.db, `update households set timezone='${tz}' where id='${w.householdId}'`);
    const civil = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const calendar = await w.api.ok('GET', `/calendar?from=${civil}&to=${civil}`);
    const dash = await w.api.ok('GET', '/dashboard/summary');
    const monthly = await w.api.ok('GET', '/reports/monthly');
    const budget = await w.api.ok('GET', '/budgets/status');
    eq(`S6 ${tz}: calendar today / dashboard month / budget month follow the civil date ${civil}`, [civil, `${civil.slice(0, 7)}-01`, `${civil.slice(0, 7)}-01`], [calendar.today, dash.period.from, budget.period.from]);
    void monthly;
  }
}

// ---------------------------------------------------------------- S7 bill variance: parts add up; currencies never compared
console.log('\nS7 utility variance');
{
  const w = await world('var');
  const prov = (await w.api.ok('POST', '/providers', { name: 'Eletro' })).id;
  const mk = async (ym, total, cur, cons, tax) => (await w.api.ok('POST', '/bills', { providerId: prov, periodStart: `${ym}-01`, periodEnd: `${ym}-28`, issueDate: `${ym}-28`, dueDate: `${ym}-28`, totalAmount: total, currency: cur, consumption: cons, lines: [{ description: 'taxa', lineType: 'TAX', amount: tax }, { description: 'energia', lineType: 'ENERGY', amount: S(D(total) - D(tax)) }] })).id;
  const a = await mk('2026-06', '82.10', 'EUR', '241', '3.00');
  const brl = await mk('2026-07', '500.00', 'BRL', '100', '10.00');
  const b = await mk('2026-08', '119.30', 'EUR', '289', '4.00');
  const v = await w.api.ok('GET', `/bills/${b}/variance`);
  eq('S7 automatic previous bill skips the BRL one', a, v.previous.id);
  const parts = D(v.consumptionEffect) + D(v.priceEffect) + D(v.taxEffect) + D(v.unexplained);
  eq('S7 consumption + price + tax + unexplained = total delta (to 1e-6)', true, parts - D(v.totalDelta) <= 2n && D(v.totalDelta) - parts <= 2n);
  eq('S7 explicit EUR x BRL comparison refused', 400, await status(w, 'GET', `/bills/${b}/variance?previousBillId=${brl}`));
  const h = await w.api.ok('GET', `/bills/history/${prov}`);
  console.log('      history of one provider carries mixed currencies:', JSON.stringify(h.map((x) => `${x.totalAmount} ${x.currency}`)));
}

// ---------------------------------------------------------------- S8 concurrency on money limits
console.log('\nS8 simultaneous requests against money limits (10 rounds each)');
{
  const w = await world('conc');
  await w.account('a', { name: 'A', currency: 'EUR', opening: '100000' });
  await w.card('k', { name: 'K', currency: 'EUR', closingDay: 20, dueDay: 1 });
  let overPaid = 0, doubleCancel = 0, overLinked = 0, fivexx = 0;
  for (let round = 0; round < 10; round++) {
    await w.api.ok('POST', '/transactions/expense', { cardId: w.book.cards.get('k').id, categoryId: w.cat('Outros / Diversos'), amount: '100.00', currency: 'EUR', date: '2026-03-05', description: `conc ${round}` });
    const pays = await Promise.all(Array.from({ length: 8 }, () => w.api.raw('POST', '/transactions/card-payment', { cardId: w.book.cards.get('k').id, fromAccountId: w.acc('a').id, amount: '100.00', date: '2026-03-25' })));
    if (pays.filter((r) => r.status === 201).length !== 1) overPaid++;
    const e = (await w.api.ok('POST', '/transactions/expense', { accountId: w.acc('a').id, categoryId: w.cat('Outros / Diversos'), amount: '10.00', currency: 'EUR', date: '2026-03-05', description: `conc e ${round}` })).id;
    const credits = [];
    for (let i = 0; i < 4; i++) credits.push((await w.api.ok('POST', '/transactions/income', { accountId: w.acc('a').id, categoryId: w.cat('Rendimentos / Reembolsos'), amount: '10.00', currency: 'EUR', date: '2026-03-06', description: `conc c ${round} ${i}` })).id);
    const links = await Promise.all(credits.map((c) => w.api.raw('POST', '/refunds/links', { creditTransactionId: c, allocations: [{ expenseTransactionId: e, amount: '10.00' }] })));
    if (links.filter((r) => r.status === 201).length !== 1) overLinked++;
    const x = (await w.api.ok('POST', '/transactions/expense', { accountId: w.acc('a').id, categoryId: w.cat('Outros / Diversos'), amount: '7.00', currency: 'EUR', date: '2026-03-05', description: `conc x ${round}` })).id;
    const cancels = await Promise.all(Array.from({ length: 6 }, () => w.api.raw('DELETE', `/transactions/${x}`, { reason: 'concorrente' })));
    if (cancels.filter((r) => r.status < 300).length !== 1) doubleCancel++;
    fivexx += [...pays, ...links, ...cancels].filter((r) => r.status >= 500).length;
  }
  eq('S8 rounds where parallel payments exceeded the statement', 0, overPaid);
  eq('S8 rounds where parallel refund links exceeded the expense', 0, overLinked);
  eq('S8 rounds where a transaction was cancelled twice', 0, doubleCancel);
  eq('S8 5xx', 0, fivexx);
}

if (args.container) C.dbInvariants(rep, args.container, args.db);
const s = rep.summary();
console.log(`\nassertions=${s.assertions} failedChecks=${Object.keys(s.failedChecks).length}`);
for (const [k, v] of Object.entries(s.failedChecks)) console.log(`FAIL ${k} ${JSON.stringify(v.samples[0]).slice(0, 600)}`);
process.exit(0);
