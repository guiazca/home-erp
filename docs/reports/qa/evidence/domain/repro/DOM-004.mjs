// A paid contract bill does not settle the recurrence charge it replaces: budget "committed" counts it
// again and "run checks" reports that it never arrived. Needs CLOCK_FILE.
import { setup, ok, today, shift, setClock, relogin, verdict } from './_common.mjs';
setClock('');
const real = new Date().toISOString().slice(0, 10), start = shift(real, -20);
setClock(`${start}T12:00:00Z`);
const c = await setup(); const m = start.slice(0, 7);
const providerId = (await ok('POST', '/providers', { name: 'ISP' })).id;
const contractId = (await ok('POST', '/contracts', { providerId, name: 'Fibra', currency: 'EUR', startDate: '2025-01-01', contractedAmount: '100.00' })).id;
await ok('POST', '/recurring', { name: 'Fibra', contractId, categoryId: c.exp, accountId: c.bank, expectedAmount: '100.00', currency: 'EUR', frequency: 'MONTHLY', startDate: start, toleranceDays: 0 });
const bill = await ok('POST', '/bills', { providerId, contractId, periodStart: shift(start, -30), periodEnd: shift(start, -1), issueDate: start, dueDate: start, totalAmount: '100.00', currency: 'EUR' });
const tx = await ok('POST', '/transactions/expense', { accountId: c.bank, categoryId: c.exp, amount: '100.00', currency: 'EUR', date: start, description: 'debito direto' });
await ok('POST', `/bills/${bill.id}/payments`, { transactionId: tx.id });
await ok('PUT', '/budgets/limits', { month: `${m}-01`, categoryId: c.exp, currency: 'EUR', plannedAmount: '150.00' });
const line = (await ok('GET', `/budgets/status?month=${m}-01`)).byCurrency[0].lines[0];
const calendar = (await ok('GET', `/calendar?from=${start}&to=${start}`)).events.map((e) => [e.source, e.status, e.outstanding]);
setClock(''); await relogin();
await ok('POST', '/inbox/run-checks');
const inbox = (await ok('GET', '/inbox')).filter((i) => i.kind === 'MISSING_CHARGE').map((i) => i.title);
verdict(line.committed !== '0.000000' || inbox.length > 0, { calendar, budget: { planned: line.planned, spent: line.spent, committed: line.committed, availableAfterCommitted: line.availableAfterCommitted }, missingAlerts: inbox });
