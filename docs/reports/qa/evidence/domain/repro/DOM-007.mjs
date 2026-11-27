// Variance compares a bill with the previous bill of ANOTHER contract of the same provider and raises an alert.
import { setup, ok, verdict } from './_common.mjs';
await setup();
const providerId = (await ok('POST', '/providers', { name: 'Operadora' })).id;
const contract = async (name, amount) => (await ok('POST', '/contracts', { providerId, name, currency: 'EUR', startDate: '2025-01-01', contractedAmount: amount })).id;
const net = await contract('Internet', '40.00'), mob = await contract('Movel', '10.00');
const bill = (contractId, end, total) => ok('POST', '/bills', { providerId, contractId, periodStart: `${end.slice(0, 7)}-01`, periodEnd: end, issueDate: end, dueDate: end, totalAmount: total, currency: 'EUR' });
const a = await bill(net, '2026-09-28', '40.00'); const other = await bill(mob, '2026-09-29', '10.00'); const cur = await bill(net, '2026-10-28', '40.00');
const v = await ok('GET', `/bills/${cur.id}/variance`);
const analysis = await ok('POST', `/bills/${cur.id}/analyse`);
verdict(v.previous.id === other.id, { internetBills: '40.00 -> 40.00', comparedWith: v.previous.id === a.id ? 'Internet' : 'Mobile', delta: v.totalDelta, narrative: v.narrative, alertsRaised: analysis.discrepancies });
