// Dates that do not exist are accepted and silently moved; other ISO forms answer 500.
import { setup, call, ok, verdict } from './_common.mjs';
const c = await setup();
const out = {};
const r = await call('POST', '/transactions/expense', { accountId: c.bank, categoryId: c.exp, amount: '10.00', currency: 'EUR', date: '2027-02-30', description: 'data inexistente' });
out['expense 2027-02-30'] = r.status < 300 ? `201, stored ${(await ok('GET', '/transactions?search=inexistente')).items[0].date}` : r.status;
const providerId = (await ok('POST', '/providers', { name: 'P' })).id;
const b = await call('POST', '/bills', { providerId, periodStart: '2027-02-01', periodEnd: '2027-02-28', issueDate: '2027-02-28', dueDate: '2027-02-31', totalAmount: '1', currency: 'EUR' });
out['bill dueDate 2027-02-31'] = b.status < 300 ? `201, stored ${b.json.dueDate.slice(0, 10)}` : b.status;
out['expense 2027-W12'] = (await call('POST', '/transactions/expense', { accountId: c.bank, categoryId: c.exp, amount: '1', currency: 'EUR', date: '2027-W12', description: 'semana' })).status;
out['report month=2027-W10'] = (await call('GET', '/reports/monthly?month=2027-W10')).status;
verdict(String(out['expense 2027-02-30']).includes('stored') || out['expense 2027-W12'] === 500, out);
