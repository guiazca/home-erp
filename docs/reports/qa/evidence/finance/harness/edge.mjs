#!/usr/bin/env node
// Targeted boundary / invalid-input probes. node edge.mjs --base URL [--out file]
// Registers its own synthetic household; needs registration open.
import { writeFileSync } from 'node:fs';
import { createClient, PASSWORD, stats, D, S } from './lib/base.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((p) => { const [k, ...v] = p.trim().split(' '); return [k, v.join(' ')]; }));
const BASE = args.base ?? 'http://127.0.0.1:3342';
const api = createClient(BASE);
const out = [];
const rnd = Math.floor(Math.random() * 1e9);
await api.ok('POST', '/auth/register', { email: `qa-edge-${rnd}@exemplo.local`, password: PASSWORD, displayName: 'Edge Ficticio' });
const flat = await api.ok('GET', '/categories/flat');
const cat = (p) => flat.find((c) => c.path === p).id;
const EXP = cat('Outros / Diversos'), INC = cat('Rendimentos / Outros rendimentos'), FEE = cat('Impostos e taxas / Taxas bancárias'), ELEC = cat('Moradia / Eletricidade');
const acc = async (name, currency, opening = '0', extra = {}) => (await api.ok('POST', '/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency, openingBalance: opening, openingBalanceDate: '2020-01-01', ...extra })).id;
const A = await acc('Edge EUR', 'EUR', '1000'), B = await acc('Edge EUR 2', 'EUR'), BR = await acc('Edge BRL', 'BRL', '1000'), JP = await acc('Edge JPY', 'JPY', '100000');
const card = (await api.ok('POST', '/cards', { name: 'Edge card', currency: 'EUR', closingDay: 31, dueDay: 10 })).id;
const jcard = (await api.ok('POST', '/cards', { name: 'Edge JPY card', currency: 'JPY', closingDay: 10, dueDay: 20 })).id;
const cardInfo = (await api.ok('GET', '/cards')).find((c) => c.id === card);

async function probe(group, label, method, path, body) {
  const r = await api.raw(method, path, body);
  const row = { group, label, status: r.status, body, response: r.status >= 400 ? (r.json?.detail ?? r.text.slice(0, 200)) : (r.json ?? r.text.slice(0, 200)) };
  out.push(row);
  return r;
}
const listOf = async (search) => (await api.ok('GET', `/transactions?search=${encodeURIComponent(search)}&limit=50`)).items;

// 1. civil dates -----------------------------------------------------------
const dates = ['2025-02-30', '2025-02-29', '2025-04-31', '2025-13-01', '2025-01-31T23:30:00-03:00', '2025-03-01T00:30:00+01:00', '20250101', '2025', '2025-01', '2025-W05', '2025-001', '2025-366', '0000-01-01', '0001-01-01', '9999-12-31', '2025-01-01T24:00', 'not-a-date', ''];
let i = 0;
for (const d of dates) {
  const desc = `edge-date-${i++}`;
  const r = await probe('date.expense', d, 'POST', '/transactions/expense', { accountId: A, categoryId: EXP, amount: '1.00', currency: 'EUR', date: d, description: desc });
  if (r.status < 300) out.at(-1).storedDate = (await listOf(desc))[0]?.date ?? 'not listed';
}
for (const [label, path, body] of [
  ['income', '/transactions/income', { accountId: A, categoryId: INC, amount: '1', currency: 'EUR', description: 'edge-inc' }],
  ['transfer', '/transactions/transfer', { fromAccountId: A, toAccountId: B, amount: '1', currency: 'EUR', description: 'edge-tr' }],
]) for (const d of ['2025-02-30', '2025-W05']) await probe(`date.${label}`, d, 'POST', path, { ...body, date: d });
await probe('date.installment', '2025-02-30', 'POST', '/transactions/installment-purchase', { cardId: card, categoryId: EXP, totalAmount: '10', installmentCount: 2, currency: 'EUR', purchaseDate: '2025-02-30', description: 'edge-inst-date' });
await probe('date.installment', '2025-W05', 'POST', '/transactions/installment-purchase', { cardId: card, categoryId: EXP, totalAmount: '10', installmentCount: 2, currency: 'EUR', purchaseDate: '2025-W05', description: 'edge-inst-date2' });
await probe('date.account-opening', '2025-02-30', 'POST', '/accounts', { name: 'Edge date acc', kind: 'ASSET', type: 'CASH', currency: 'EUR', openingBalanceDate: '2025-02-30' });
for (const m of ['2025-02-30', '2025-13-01', '2025-W05', '20250101', '2025-01-31T23:30:00-03:00']) {
  for (const p of ['/reports/monthly', '/reports/balances', '/dashboard/summary', '/budgets/status', '/benefit-cards']) {
    const r = await probe('date.query', `${p}?month=${m}`, 'GET', `${p}?month=${encodeURIComponent(m)}`);
    if (r.status < 300) out.at(-1).response = r.json.period ?? r.json.month?.period ?? '(ok)';
  }
  await probe('date.export', m, 'GET', `/reports/export/transactions?from=${encodeURIComponent(m)}&to=2025-12-31`);
}
await probe('date.budget-limit', '2025-02-30', 'PUT', '/budgets/limits', { month: '2025-02-30', categoryId: EXP, currency: 'EUR', plannedAmount: '10' });
await probe('date.budget-limit', '2025-W05', 'PUT', '/budgets/limits', { month: '2025-W05', categoryId: EXP, currency: 'EUR', plannedAmount: '10' });
const prov = (await api.ok('POST', '/providers', { name: 'Edge Provider' })).id;
await probe('date.bill', 'periodEnd 2025-02-30', 'POST', '/bills', { providerId: prov, periodStart: '2025-02-01', periodEnd: '2025-02-30', issueDate: '2025-02-01', dueDate: '2025-02-30', totalAmount: '10', currency: 'EUR' });
await probe('date.bill', '2025-W05', 'POST', '/bills', { providerId: prov, periodStart: '2025-W05', periodEnd: '2025-W06', issueDate: '2025-02-01', dueDate: '2025-02-20', totalAmount: '10', currency: 'EUR' });
await probe('date.recurring', '2025-02-30', 'POST', '/recurring', { name: 'edge rec', expectedAmount: '1', currency: 'EUR', frequency: 'MONTHLY', startDate: '2025-02-30' });
await probe('date.calendar-strict', '2025-02-30', 'POST', '/calendar/events', { title: 'x', startDate: '2025-02-30' });
await probe('date.rate-strict', '2025-02-30', 'POST', '/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.17', referenceDate: '2025-02-30', source: 'edge' });

// 2. amounts ----------------------------------------------------------------
for (const a of ['0', '0.000000', '-1', '1e3', ' 1', '1,5', '1.0000001', '999999999999999', 1.5, null, '99999999999999.999999', '0.000001', '0.005']) {
  await probe('amount.expense', JSON.stringify(a), 'POST', '/transactions/expense', { accountId: B, categoryId: EXP, amount: a, currency: 'EUR', date: '2024-01-15', description: `edge-amt-${JSON.stringify(a)}` });
}
// two maximal purchases on one card statement
const big = (n) => ({ cardId: card, categoryId: EXP, amount: '99999999999999.999999', currency: 'EUR', date: '2024-03-15', description: `edge-big-${n}` });
await probe('amount.card-max', 'first max purchase', 'POST', '/transactions/expense', big(1));
await probe('amount.card-max', 'second max purchase same statement', 'POST', '/transactions/expense', big(2));
await probe('amount.card-max', 'cards after', 'GET', '/cards');
const bigAcc = await acc('Edge big opening', 'EUR', '99999999999999.999999');
await api.ok('POST', '/transactions/income', { accountId: bigAcc, categoryId: INC, amount: '99999999999999.999999', currency: 'EUR', date: '2024-04-01', description: 'edge-big-inc' });
const al = await api.ok('GET', '/accounts');
out.push({ group: 'amount.precision', label: 'balance of 2 x max must be exact string', status: 200, response: al.find((x) => x.id === bigAcc).balance, expected: '199999999999999.999998' });
const mr = await api.ok('GET', '/reports/monthly?month=2024-04-01');
out.push({ group: 'amount.precision', label: 'monthly income exact', status: 200, response: mr.income });
const raw = await api.raw('GET', '/accounts');
out.push({ group: 'amount.precision', label: 'any JSON number among money fields', status: 200, response: /"(balance|openingBalance)":\s*-?\d/.test(raw.text) ? 'NUMBER FOUND' : 'all strings' });

// 3. installments -----------------------------------------------------------
let n = 0;
for (const [label, extra] of [
  ['total 0', { totalAmount: '0', installmentCount: 2 }],
  ['total 0.01 in 2', { totalAmount: '0.01', installmentCount: 2 }],
  ['total 0.001 in 1', { totalAmount: '0.001', installmentCount: 1 }],
  ['total 100.005 in 3 (sub-cent EUR)', { totalAmount: '100.005', installmentCount: 3 }],
  ['total 10.999999 in 3', { totalAmount: '10.999999', installmentCount: 3 }],
  ['financed 0', { totalAmount: '100', financedAmount: '0', installmentCount: 2 }],
  ['financed below principal', { totalAmount: '100', financedAmount: '1', installmentCount: 1 }],
  ['count 0', { totalAmount: '100', installmentCount: 0 }],
  ['count 121', { totalAmount: '1000', installmentCount: 121 }],
  ['count 2.5', { totalAmount: '100', installmentCount: 2.5 }],
  ['count 120 of 1.20', { totalAmount: '1.20', installmentCount: 120 }],
  ['huge 120', { totalAmount: '99999999999999.99', installmentCount: 120 }],
  ['firstStatementMonth 1900-01 (before purchase)', { totalAmount: '10', installmentCount: 2, firstStatementMonth: '1900-01' }],
]) {
  const desc = `edge-plan-${++n}`;
  const r = await probe('installment', label, 'POST', '/transactions/installment-purchase', { cardId: card, categoryId: EXP, currency: 'EUR', purchaseDate: '2024-05-10', description: desc, ...extra });
  if (r.status < 300) { const items = await listOf(`${desc} (`); out.at(-1).stored = { rows: items.length, sum: S(items.reduce((a, x) => a + D(x.amount), 0n)), first: items.at(-1)?.date, amounts: [...new Set(items.map((x) => x.amount))] }; }
}
const jr = await probe('installment', 'JPY 100.5 in 2', 'POST', '/transactions/installment-purchase', { cardId: jcard, categoryId: EXP, currency: 'JPY', totalAmount: '100.5', installmentCount: 2, purchaseDate: '2024-05-10', description: 'edge-plan-jpy' });
if (jr.status < 300) { const items = await listOf('edge-plan-jpy ('); out.at(-1).stored = items.map((x) => x.amount); }

// 4. transfers -------------------------------------------------------------
const tr = (extra, d) => ({ fromAccountId: A, toAccountId: B, amount: '10', currency: 'EUR', date: '2024-02-01', description: d, ...extra });
await probe('transfer', 'same account', 'POST', '/transactions/transfer', tr({ toAccountId: A }, 't1'));
await probe('transfer', 'same currency but receivedAmount differs (no receivedCurrency)', 'POST', '/transactions/transfer', tr({ receivedAmount: '999' }, 'edge-t2'));
await probe('transfer', 'same currency, receivedCurrency equal, receivedAmount differs', 'POST', '/transactions/transfer', tr({ receivedAmount: '999', receivedCurrency: 'EUR' }, 'edge-t3'));
await probe('transfer', 'same currency with exchangeRate 5 (ignored?)', 'POST', '/transactions/transfer', tr({ exchangeRate: '5' }, 'edge-t4'));
const cross = (extra, d) => ({ fromAccountId: A, toAccountId: BR, amount: '10', currency: 'EUR', receivedAmount: '60', receivedCurrency: 'BRL', date: '2024-02-01', description: d, ...extra });
await probe('transfer', 'cross exchangeRate "0"', 'POST', '/transactions/transfer', cross({ exchangeRate: '0' }, 'edge-t5'));
await probe('transfer', 'cross exchangeRate inconsistent with amounts', 'POST', '/transactions/transfer', cross({ exchangeRate: '123.456' }, 'edge-t6'));
await probe('transfer', 'cross receivedAmount 0', 'POST', '/transactions/transfer', cross({ receivedAmount: '0' }, 'edge-t7'));
await probe('transfer', 'cross missing receivedAmount', 'POST', '/transactions/transfer', cross({ receivedAmount: undefined }, 'edge-t8'));
await probe('transfer', 'fee without category', 'POST', '/transactions/transfer', tr({ feeAmount: '1' }, 'edge-t9'));
await probe('transfer', 'fee with income category', 'POST', '/transactions/transfer', tr({ feeAmount: '1', feeCategoryId: INC }, 'edge-t10'));
await probe('transfer', 'fee 0', 'POST', '/transactions/transfer', tr({ feeAmount: '0', feeCategoryId: FEE }, 'edge-t11'));
await probe('transfer', 'feeCategory without amount', 'POST', '/transactions/transfer', tr({ feeCategoryId: FEE }, 'edge-t12'));
await probe('transfer', 'currency mismatch with source', 'POST', '/transactions/transfer', tr({ currency: 'BRL' }, 'edge-t13'));
await probe('transfer', 'to card account', 'POST', '/transactions/transfer', tr({ toAccountId: cardInfo.accountId }, 'edge-t14'));
await probe('transfer', 'from card account', 'POST', '/transactions/transfer', tr({ fromAccountId: cardInfo.accountId }, 'edge-t15'));

// 5. misc money inputs ------------------------------------------------------
await probe('card-payment', 'negative', 'POST', '/transactions/card-payment', { cardId: card, fromAccountId: A, amount: '-5', date: '2024-06-01' });
await probe('card-payment', 'zero', 'POST', '/transactions/card-payment', { cardId: card, fromAccountId: A, amount: '0.000000', date: '2024-06-01' });
await probe('card-payment', 'from BRL account', 'POST', '/transactions/card-payment', { cardId: card, fromAccountId: BR, amount: '5', date: '2024-06-01' });
await probe('account', 'currency ZZZ', 'POST', '/accounts', { name: 'zzz', kind: 'ASSET', type: 'CASH', currency: 'ZZZ' });
await probe('account', 'openingBalance 15 digits', 'POST', '/accounts', { name: 'big15', kind: 'ASSET', type: 'CASH', currency: 'EUR', openingBalance: '999999999999999' });
await probe('account', 'kind LIABILITY type CHECKING', 'POST', '/accounts', { name: 'liab', kind: 'LIABILITY', type: 'CHECKING', currency: 'EUR', openingBalance: '100' });
await probe('account', 'type CREDIT_CARD without card', 'POST', '/accounts', { name: 'orphan cc', kind: 'ASSET', type: 'CREDIT_CARD', currency: 'EUR' });
await probe('rate', 'rate 13 integer digits', 'POST', '/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '1000000000000', referenceDate: '2024-01-01', source: 'edge' });
await probe('rate', 'zero', 'POST', '/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.000000000000', referenceDate: '2024-01-01', source: 'edge' });
await probe('rate', 'same currency', 'POST', '/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'EUR', rate: '1', referenceDate: '2024-01-01', source: 'edge' });
await probe('rate', 'datetime with offset as referenceDate', 'POST', '/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.2', referenceDate: '2024-01-31T23:00:00-03:00', source: 'edge' });
await probe('budget', 'zero limit', 'PUT', '/budgets/limits', { month: '2024-01-01', categoryId: EXP, currency: 'EUR', plannedAmount: '0' });
await probe('budget', 'currency of non-existent code', 'PUT', '/budgets/limits', { month: '2024-01-01', categoryId: EXP, currency: 'ZZZ', plannedAmount: '5' });
await probe('budget', 'max+1 digits', 'PUT', '/budgets/limits', { month: '2024-01-01', categoryId: EXP, currency: 'EUR', plannedAmount: '999999999999999' });
await probe('budget', 'huge limit 14 digits', 'PUT', '/budgets/limits', { month: '2024-01-01', categoryId: EXP, currency: 'EUR', plannedAmount: '99999999999999' });
await probe('bill', 'total 15 digits', 'POST', '/bills', { providerId: prov, periodStart: '2025-02-01', periodEnd: '2025-02-28', issueDate: '2025-02-01', dueDate: '2025-02-20', totalAmount: '999999999999999', currency: 'EUR' });
await probe('bill', 'consumption 1e-6 vs 14-digit total (unit price)', 'POST', '/bills', { providerId: prov, periodStart: '2025-03-01', periodEnd: '2025-03-28', issueDate: '2025-03-01', dueDate: '2025-03-20', totalAmount: '99999999999999', currency: 'EUR', consumption: '0.000001' });
await probe('bill', 'history after huge', 'GET', `/bills/history/${prov}`);
await probe('list', 'limit 201', 'GET', '/transactions?limit=201');
await probe('list', 'cursor unknown uuid', 'GET', '/transactions?cursor=00000000-0000-7000-8000-000000000000');
await probe('annual', 'year 1999', 'GET', '/reports/annual?year=1999');
await probe('annual', 'year abc', 'GET', '/reports/annual?year=abc');

const fivex = out.filter((r) => r.status >= 500);
const report = { base: BASE, probes: out.length, server5xx: fivex.length, results: out };
writeFileSync(args.out ?? 'edge.json', JSON.stringify(report, null, 2));
for (const r of out) console.log(r.group.padEnd(18), String(r.status), r.label.slice(0, 60).padEnd(60), r.storedDate ? `stored=${r.storedDate}` : '', r.stored ? JSON.stringify(r.stored) : '', r.status >= 500 ? String(r.response).slice(0, 160).replace(/\s+/g, ' ') : (['amount.precision'].includes(r.group) ? r.response : ''));
console.log(`probes=${out.length} 5xx=${fivex.length}`);
