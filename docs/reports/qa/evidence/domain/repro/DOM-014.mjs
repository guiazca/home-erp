// Statement status does not follow time: an overdue closed statement stays OPEN, and the still-open cycle
// becomes CLOSED after a payment is cancelled.
import { setup, ok, today, shift, verdict } from './_common.mjs';
const c = await setup(); const t = await today();
const closingDay = Math.min(28, Number(shift(t, 5).slice(8)));
const card = await ok('POST', '/cards', { name: 'Cartao', currency: 'EUR', closingDay, dueDay: closingDay });
const buy = (amount, date) => ok('POST', '/transactions/expense', { cardId: card.id, categoryId: c.exp, amount, currency: 'EUR', date, description: 'x' });
const old = (await buy('100.00', shift(t, -120))).cardStatementId;
const cur = (await buy('50.00', t)).cardStatementId;
const p = await ok('POST', '/transactions/card-payment', { cardId: card.id, fromAccountId: c.bank, amount: '10.00', date: t, statementId: cur });
await ok('DELETE', `/transactions/${p.id}`, { reason: 'engano de teste' });
const all = await ok('GET', `/cards/${card.id}/statements`);
const pick = (id) => { const s = all.find((x) => x.id === id); return { closing: s.closingDate, due: s.dueDate, outstanding: s.outstanding, status: s.status }; };
verdict(pick(cur).status === 'CLOSED' && pick(cur).closing >= t, { today: t, overdueOld: pick(old), openCycle: pick(cur) });
