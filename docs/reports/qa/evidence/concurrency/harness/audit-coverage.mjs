// How many audit events does ONE successful write produce, route by route? usage: node audit-coverage.mjs <api>
import { household, must, uniq, today, one, sql } from './lib.mjs';
const hh = await household(); const c = hh.c; const H = hh.id; const date = today();
const n = () => Number(one(`select count(*) from audit_events where "householdId"='${H}'`));
const out = [];
async function probe(label, fn) { const a = n(); const r = await fn(); out.push({ route: label, status: r.status, auditEvents: n() - a }); return r.json; }
const acc = await probe('POST /accounts', () => c.post('/accounts', { name: uniq('a'), kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }));
const cat = await probe('POST /categories', () => c.post('/categories', { name: uniq('c'), type: 'EXPENSE' }));
await probe('PATCH /categories/{id}', () => c.patch(`/categories/${cat.id}`, { name: uniq('c2') }));
await probe('POST /cards', () => c.post('/cards', { name: uniq('k'), currency: 'EUR', closingDay: 5, dueDay: 15 }));
const p = await probe('POST /providers', () => c.post('/providers', { name: uniq('p') }));
await probe('POST /contracts', () => c.post('/contracts', { providerId: p.id, name: uniq('ct'), currency: 'EUR', startDate: '2026-01-01' }));
await probe('POST /bills', () => c.post('/bills', { providerId: p.id, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '5.00', currency: 'EUR' }));
const rec = await probe('POST /recurring', () => c.post('/recurring', { name: uniq('r'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01' }));
await probe('POST /people', () => c.post('/people', { displayName: uniq('pp') }));
await probe('POST /exchange-rates', () => c.post('/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'BRL', rate: '6.0', referenceDate: '2026-02-02', source: 'fonte sintética' }));
await probe('POST /calendar/events', () => c.post('/calendar/events', { title: uniq('e'), startDate: '2026-12-01' }));
await probe('POST /categorization/rules', () => c.post('/categorization/rules', { pattern: uniq('RULE'), categoryId: hh.expenseCat }));
await probe('PUT /budgets/limits', () => c.put('/budgets/limits', { month: '2026-11-01', categoryId: hh.expenseCat, currency: 'EUR', plannedAmount: '10.00' }));
const ex = await probe('POST /transactions/expense', () => c.post('/transactions/expense', { accountId: acc.id, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date, description: 'x' }));
await probe('PATCH /transactions/{id}/category', () => c.patch(`/transactions/${ex.id}/category`, { categoryId: hh.expenseCats[1] }));
await probe('PATCH /profile', () => c.patch('/profile', { displayName: 'Outro Nome' }));
await probe('POST /inbox/run-checks (nothing to do)', () => c.post('/inbox/run-checks', {}));
void rec; void must;
out.forEach((o) => console.log(JSON.stringify(o)));
console.log('HUMAN events without actorId in this household:', JSON.stringify(sql(`select action, count(*) from audit_events where "householdId"='${H}' and "actorType"='HUMAN' and "actorId" is null group by 1 order by 1`)));
