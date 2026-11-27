#!/usr/bin/env node
// FX policy boundaries (docs/operations/05), hand-computed. node scenarios-fx.mjs --base URL
import { S, D } from './lib/base.mjs';
import { World } from './lib/world.mjs';
import * as C from './lib/checks.mjs';
const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://127.0.0.1:3342';
const rep = new C.Report();
const eq = (n, e, a) => { const ok = rep.eq(n, n, e, a); console.log(`${ok ? 'ok   ' : 'FAIL '} ${n} -> ${JSON.stringify(a)}${ok ? '' : ` (expected ${JSON.stringify(e)})`}`); };
const w = new World(BASE, 'fx'); await w.register({ email: `qa-fx-${process.pid}@exemplo.local`, baseCurrency: 'EUR', name: 'FX Ficticio' });
await w.account('br', { name: 'BR', currency: 'BRL', opening: '10000' }); await w.account('eu', { name: 'EU', currency: 'EUR', opening: '1000' }); await w.account('us', { name: 'US', currency: 'USD', opening: '1000' });
const exp = (acc, amount, date) => w.expense({ acc, cat: 'Outros / Diversos', amount, date });
const month = (ym) => w.api.ok('GET', `/reports/monthly?month=${ym}-01`);
await exp('br', '100.00', '2024-01-09');                       // before any rate
await w.rate('BRL', 'EUR', '0.2', '2024-01-10');
await exp('br', '100.00', '2024-01-10');                       // same day -> 20
await exp('br', '100.00', '2024-02-10');                       // +31 days -> 20
await exp('br', '100.00', '2024-02-11');                       // +32 days -> unconverted
await w.rate('EUR', 'USD', '1.1', '2024-01-10');               // inverse direction must not be used
await exp('us', '11.00', '2024-01-10');
let r = await month('2024-01');
eq('Jan base = only the same-day BRL expense (20.000000 + 0 USD)', '20.000000', S(D(r.expenses)));
eq('Jan unconverted keeps both currencies apart', ['BRL:100.000000', 'USD:11.000000'], r.unconverted.map((u) => `${u.currency}:${S(D(u.expenses))}`).sort());
eq('Jan original totals never add currencies', ['BRL:200.000000', 'USD:11.000000'], r.byCurrency.map((c) => `${c.currency}:${S(D(c.expenses))}`).sort());
r = await month('2024-02');
eq('Feb: day +31 converted, day +32 not', ['20.000000', 1], [S(D(r.expenses)), r.unconvertedCount]);
await w.rate('BRL', 'EUR', '0.3', '2024-01-10', 'correction same reference date');
eq('same reference date: latest record wins (Jan 10 now 30)', '30.000000', S(D((await month('2024-01')).expenses)));
// rounding of a conversion at the 7th decimal, ties
await w.rate('BRL', 'EUR', '0.1234565', '2024-05-01'); await exp('br', '1.00', '2024-05-01');
await w.rate('BRL', 'EUR', '0.1234575', '2024-06-20'); await exp('br', '1.00', '2024-06-20');
eq('tie rounds half-even at 6 decimals (0.1234565 -> 0.123456)', '0.123456', S(D((await month('2024-05')).expenses)));
eq('tie rounds half-even at 6 decimals (0.1234575 -> 0.123458)', '0.123458', S(D((await month('2024-06')).expenses)));
// previous year rate reaches January through the 31-day window, also in the annual report
await w.rate('BRL', 'EUR', '0.25', '2024-12-20'); await exp('br', '8.00', '2025-01-05'); await exp('br', '4.00', '2024-12-25');
const a25 = await w.api.ok('GET', '/reports/annual?year=2025');
eq('annual 2025 uses the December rate for 5 January', ['2.000000', 0], [S(D(a25.expenses)), a25.unconvertedCount]);
eq('annual 2025 previous-year comparison converts 2024 with 2024 rates', true, a25.previousYear !== null);
await C.monthly(rep, w, '2024-12'); await C.annual(rep, w, 2024); await C.annual(rep, w, 2025);
const bal = await w.api.ok('GET', '/reports/balances?month=2025-01-01');
eq('net worth: base currency only, BRL/USD never added', ['1000.000000', true], [S(D(bal.netWorth)), bal.unconvertedCount > 0]);
const dash = await w.api.ok('GET', '/dashboard/summary?month=2024-01-01');
eq('dashboard expense field is EUR only (no EUR movements in Jan)', '0.000000', S(D(dash.month.expense)));
eq('dashboard has no cross-currency total field', ['BRL', 'EUR', 'USD'], Object.keys(dash.balancesByCurrency).sort());
const s = rep.summary();
console.log(`assertions=${s.assertions} failed=${Object.keys(s.failedChecks).length}`, JSON.stringify(s.failedChecks).slice(0, 800));
process.exit(Object.keys(s.failedChecks).length ? 1 : 0);
