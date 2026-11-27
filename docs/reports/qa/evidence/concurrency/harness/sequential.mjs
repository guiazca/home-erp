// Same request twice, one after the other: tells apart "allowed by design" from "check-then-act race".
import { household, must, uniq, today } from './lib.mjs';
const hh = await household(); const c = hh.c; const A = await hh.account();
const twice = async (label, path, body) => { const a = await c.post(path, body), b = await c.post(path, body); console.log(label.padEnd(30), a.status, b.status, b.status >= 300 ? b.json?.detail : ''); };
await twice('categories root', '/categories', { name: uniq('cat'), type: 'EXPENSE' });
const prov = uniq('Prov'); await c.post('/providers', { name: prov.toLowerCase() });
const r = await c.post('/providers', { name: prov.toUpperCase() }); console.log('providers case differs'.padEnd(30), r.status, r.json?.detail ?? '');
await twice('recurring', '/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: today(), accountId: A });
await twice('recurring no account', '/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: today() });
await twice('exchange-rates', '/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'BRL', rate: '6.2', referenceDate: '2024-05-05', source: 'fonte sintética' });
const p = must(await c.post('/providers', { name: uniq('p') }), 'p').id;
await twice('bills same number', '/bills', { providerId: p, billNumber: 'FT-1', periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '50.00', currency: 'EUR' });
