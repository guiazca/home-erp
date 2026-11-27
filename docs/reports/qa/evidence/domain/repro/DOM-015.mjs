// After a confirmed retroactive price change the old divergence alert stays open with the old figures; for
// periods older than 366 days not even "run checks" closes it.
import { setup, ok, today, shift, verdict } from './_common.mjs';
await setup(); const t = await today();
const providerId = (await ok('POST', '/providers', { name: 'ISP' })).id;
const contractId = (await ok('POST', '/contracts', { providerId, name: 'Fibra', currency: 'EUR', startDate: shift(t, -900), contractedAmount: '40.00' })).id;
const bill = (end) => ok('POST', '/bills', { providerId, contractId, periodStart: shift(end, -29), periodEnd: end, issueDate: end, dueDate: end, totalAmount: '45.00', currency: 'EUR' });
const recent = await bill(shift(t, -60)), old = await bill(shift(t, -500));
await ok('PATCH', `/contracts/${contractId}`, { contractedAmount: '45.00', priceEffectiveFrom: shift(t, -600), confirmPastPrice: true });
const open = async () => (await ok('GET', '/inbox')).filter((i) => i.kind === 'DISCREPANCY').map((i) => (i.subject.id === recent.id ? 'recent bill' : i.subject.id === old.id ? '500-day-old bill' : i.subject.id));
const afterSave = await open();
await ok('POST', '/inbox/run-checks');
const afterChecks = await open();
const conforms = (await ok('GET', `/bills/${old.id}/audit`)).contracted;
verdict(afterSave.length > 0, { openAfterSaving: afterSave, openAfterRunChecks: afterChecks, oldBillExpectedNow: conforms });
