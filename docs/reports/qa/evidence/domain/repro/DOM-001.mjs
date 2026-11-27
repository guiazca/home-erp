// A paid (or discarded) recurring charge comes back as a new commitment after changing the day of month.
import { setup, ok, today, nextMonth, monthEnd, verdict } from './_common.mjs';
const c = await setup(); const t = await today(); const m = nextMonth(t);
const rule = await ok('POST', '/recurring', { name: 'Renda', categoryId: c.exp, accountId: c.bank, expectedAmount: '100.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 10, startDate: `${m}-01` });
const cal = async () => (await ok('GET', `/calendar?from=${m}-01&to=${monthEnd(m)}`)).events.filter((e) => e.source === 'RECURRING');
const charge = (await cal())[0].expectedChargeId;
const tx = await ok('POST', '/transactions/expense', { accountId: c.bank, categoryId: c.exp, amount: '100.00', currency: 'EUR', date: t, description: 'renda paga' });
await ok('POST', `/recurring/charges/${charge}/match`, { transactionId: tx.id });
const before = (await cal()).map((e) => [e.date, e.status, e.outstanding]);
await ok('PATCH', `/recurring/${rule.id}`, { dayOfMonth: 12 });
const events = await cal();
const phantom = events.find((e) => e.date === `${m}-12` && e.status !== 'PAID');
verdict(Boolean(phantom), { before, after: events.map((e) => [e.date, e.status, e.outstanding, e.expectedChargeId ? 'can be matched/discarded' : 'no charge id: cannot be matched or discarded']) });
