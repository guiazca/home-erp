#!/usr/bin/env node
// TINY data set with expectations worked out BY HAND (see the arithmetic in the comments).
// Three-way check: hand numbers vs API, then the independent oracle vs API.
//   node tiny.mjs --base URL      (registration open; creates its own household)
import { S, D } from './lib/base.mjs';
import { World } from './lib/world.mjs';
import * as C from './lib/checks.mjs';

const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://127.0.0.1:3342';
const rep = new C.Report();
let hand = 0, handFailed = 0;
const eq = (name, expected, actual) => { hand++; const ok = rep.eq('hand', name, expected, actual); if (!ok) handFailed++; console.log(`${ok ? 'ok   ' : 'FAIL '} ${name} -> ${JSON.stringify(actual)}${ok ? '' : ` (hand: ${JSON.stringify(expected)})`}`); };
const m = (s) => Number.isNaN(s) ? s : S(D(s)).replace(/0{4}$/, '');

const w = new World(BASE, 'tiny');
await w.register({ email: `qa-tiny-${process.pid}@exemplo.local`, baseCurrency: 'EUR', name: 'Tiny Ficticio' });
await w.person('p1', 'Um'); await w.person('p2', 'Dois');
const open = '2026-01-01';
await w.account('A', { name: 'A', currency: 'EUR', opening: '1000.00', holder: 'p1', openingDate: open });
await w.account('B', { name: 'B', currency: 'EUR', opening: '500.00', holder: 'p2', openingDate: open });
await w.account('R', { name: 'R', currency: 'BRL', opening: '2000.00', holder: 'p1', openingDate: open });
await w.card('K', { name: 'K', currency: 'EUR', closingDay: 20, dueDay: 1, holder: 'p2' });
await w.benefit('M', { name: 'M', currency: 'EUR', opening: '0', holder: 'p2', openingDate: open });
await w.rate('BRL', 'EUR', '0.2', '2026-01-01');
await w.budget('2026-01', 'Alimentação / Supermercado', 'EUR', '100.00');

await w.transfer({ from: 'A', to: 'B', amount: '200.00', date: '2026-01-05' });
await w.installments({ card: 'K', cat: 'Compras / Casa', total: '100.00', count: 3, date: '2026-01-10' }); // 33.33 33.33 33.34
const groceries = await w.expense({ acc: 'A', cat: 'Alimentação / Supermercado', amount: '100.00', date: '2026-01-15' });
await w.expense({ acc: 'R', cat: 'Outros / Diversos', amount: '150.00', date: '2026-01-10' });
await w.transfer({ from: 'A', to: 'R', amount: '100.00', received: '600.00', fee: '2.00', feeCat: 'Impostos e taxas / Taxas bancárias', date: '2026-01-12' });
await w.expense({ card: 'K', cat: 'Outros / Diversos', amount: '60.00', date: '2026-01-20' }); // closing day -> January statement
await w.expense({ card: 'K', cat: 'Outros / Diversos', amount: '40.00', date: '2026-01-21' }); // next day -> February statement
await w.topUp('M', '100.00', '2026-01-28');
await w.purchase('M', { amount: '30.00', date: '2026-01-29', cat: 'Alimentação / Restaurantes', other: { acc: 'B', amount: '5.00' } });
const refund = await w.income({ acc: 'A', cat: 'Rendimentos / Reembolsos', amount: '10.00', date: '2026-01-30' });
await w.link(refund, [[groceries, '10.00']]);
await w.income({ acc: 'A', cat: 'Rendimentos / Salário', amount: '2000.00', date: '2026-01-31' });
await w.pay({ card: 'K', from: 'B', amount: '93.33', date: '2026-02-01' }); // January statement = 60 + 33.33
await w.expense({ acc: 'A', cat: 'Outros / Diversos', amount: '20.00', date: '2026-02-28' });

// ---- balances (all dates)
// A = 1000 -200 -100 -100 -2 +10 +2000 -20 = 2588.00
// B = 500 +200 -5 -93.33 = 601.67 ; R = 2000 -150 +600 = 2450.00 BRL ; M = 100 -25 = 75.00
// K = -100(installments) -60 -40 +93.33 = -106.67
const list = await w.api.ok('GET', '/accounts');
const bal = (k) => m(list.find((a) => a.id === w.acc(k).id).balance);
eq('balances A B R M', ['2588.00', '601.67', '2450.00', '75.00'], ['A', 'B', 'R', 'M'].map(bal));
eq('card debt', '106.67', m((await w.api.ok('GET', '/cards'))[0].currentDebt));
const st = (await w.api.ok('GET', `/cards/${w.book.cards.get('K').id}/statements`)).sort((a, b) => a.closingDate.localeCompare(b.closingDate));
// Jan: 60+33.33=93.33 paid; Feb: 40+33.33=73.33; Mar: 33.34. Open 73.33+33.34 = 106.67 = debt
eq('statements closing:total:outstanding', ['2026-01-20:93.33:0.00', '2026-02-20:73.33:73.33', '2026-03-20:33.34:33.34'], st.map((s) => `${s.closingDate}:${m(s.totalAmount ?? s.total)}:${m(s.outstanding)}`));
const dash = await w.api.ok('GET', '/dashboard/summary?month=2026-01-01');
// bank money EUR = 2588.00 + 601.67 = 3189.67 (benefit and card apart)
eq('dashboard bank balances', { BRL: '2450.00', EUR: '3189.67' }, Object.fromEntries(Object.entries(dash.balancesByCurrency).sort().map(([k, v]) => [k, m(v)])));
eq('dashboard benefits', { EUR: '75.00' }, Object.fromEntries(Object.entries(dash.benefitsByCurrency).map(([k, v]) => [k, m(v)])));

// ---- January
// EUR gross = 100 + 60 + 40 + 2(fee) + 30(benefit) = 232.00 ; refund 10 ; net 222.00 ; income 2000.00
// BRL = 150.00 -> base at 0.2 = 30.00 ; base expenses 252.00 ; base net 1748.00
const jan = await w.api.ok('GET', '/reports/monthly?month=2026-01-01');
eq('Jan per currency income/expenses/gross/refunds', ['BRL:0.00:150.00:150.00:0.00', 'EUR:2000.00:222.00:232.00:10.00'], jan.byCurrency.map((c) => `${c.currency}:${m(c.income)}:${m(c.expenses)}:${m(c.grossExpenses)}:${m(c.refunds)}`));
eq('Jan base income/expenses/net', ['2000.00', '252.00', '1748.00'], [m(jan.income), m(jan.expenses), m(jan.net)]);
// per person: Um = 100 - 10 + 2 + 30(BRL) = 122.00 ; Dois = 60 + 40 + 30 = 130.00
// (fee transfer here is between two accounts of the SAME holder, so FIN-002 does not show)
eq('Jan per person', ['Dois:130.00', 'Um:122.00'], jan.expensesByPerson.map((p) => `${p.personId === w.book.people.get('p1') ? 'Um' : 'Dois'}:${m(p.total)}`).sort());
// budget 100.00: spent 100 - 10 = 90.00 -> 90.0% NEAR
const bud = (await w.api.ok('GET', '/budgets/status?month=2026-01-01')).byCurrency.find((c) => c.currency === 'EUR').lines[0];
eq('Jan budget spent/available/percent/status', ['90.00', '10.00', '90.0', 'NEAR'], [m(bud.spent), m(bud.available), bud.usedPercent, bud.status]);
// balances up to 31 Jan: A 2608.00, B 695.00, K -100.00 (installments are dated later) -> 3203.00
const br = await w.api.ok('GET', '/reports/balances?month=2026-01-01');
eq('Jan balances report byCurrency and netWorth', [['BRL:2450.00', 'EUR:3203.00'], '3203.00'], [br.byCurrency.map((c) => `${c.currency}:${m(c.balance)}`), m(br.netWorth)]);

// ---- later months: installments count on their due date
for (const [ym, v] of [['2026-02', '53.33'], ['2026-03', '33.33'], ['2026-04', '33.34']]) {
  eq(`${ym} EUR expenses`, v, m((await w.api.ok('GET', `/reports/monthly?month=${ym}-01`)).expenses));
}
// year: 252.00 + 53.33 + 33.33 + 33.34 = 372.00
const y = await w.api.ok('GET', '/reports/annual?year=2026');
eq('2026 income/expenses', ['2000.00', '372.00'], [m(y.income), m(y.expenses)]);
const simple = C.parseCsv((await w.api.raw('GET', '/reports/export/transactions?from=2026-01-01&to=2026-01-31&mode=simple')).text);
// January rows: 2 transfers, 2 account expenses, 2 card purchases, top-up, benefit purchase, 2 incomes = 10
eq('Jan simple CSV rows', 10, simple.length);

// ---- oracle agrees with the same views
await C.accounts(rep, w); await C.cards(rep, w);
for (const ym of ['2026-01', '2026-02', '2026-03', '2026-04']) { await C.monthly(rep, w, ym); await C.budgets(rep, w, ym); await C.dashboardMonth(rep, w, ym); await C.balancesReport(rep, w, ym); await C.benefitReport(rep, w, ym); }
await C.annual(rep, w, 2026); await C.exports_(rep, w, '2026-01-01', '2026-12-31');

// ---- extra evidence for FIN-009: what a same-currency transfer with receivedAmount=999 really moves
const before = (await w.api.ok('GET', '/accounts')).find((a) => a.id === w.acc('B').id).balance;
await w.api.ok('POST', '/transactions/transfer', { fromAccountId: w.acc('A').id, toAccountId: w.acc('B').id, amount: '10', currency: 'EUR', receivedAmount: '999', date: '2026-03-10', description: 'fin009' });
const after = (await w.api.ok('GET', '/accounts')).find((a) => a.id === w.acc('B').id).balance;
console.log(`info  FIN-009: receivedAmount=999 sent with amount=10; destination balance changed by ${S(D(after) - D(before))}`);

const s = rep.summary();
console.log(`\nhand-computed checks=${hand} failed=${handFailed} ; total assertions=${s.assertions} failedChecks=${Object.keys(s.failedChecks).length}`);
for (const [k, v] of Object.entries(s.failedChecks)) console.log(`FAIL ${k} ${JSON.stringify(v.samples[0]).slice(0, 500)}`);
process.exit(Object.keys(s.failedChecks).length ? 1 : 0);
