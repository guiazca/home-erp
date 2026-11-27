// A purchase sent with a time of day on the closing day goes to the NEXT statement, although the stored
// date belongs to the cycle that closes that day.
import { setup, ok, verdict } from './_common.mjs';
const c = await setup();
const card = await ok('POST', '/cards', { name: 'Cartao', currency: 'EUR', closingDay: 20, dueDay: 5 });
const buy = async (date) => { await ok('POST', '/transactions/expense', { cardId: card.id, categoryId: c.exp, amount: '10.00', currency: 'EUR', date, description: date }); };
await buy('2027-03-20'); await buy('2027-03-20T10:30:00Z');
const statements = await ok('GET', `/cards/${card.id}/statements`);
const march = statements.find((s) => s.closingDate === '2027-03-20');
const april = statements.find((s) => s.closingDate === '2027-04-20');
const aprilLines = april ? (await ok('GET', `/cards/statements/${april.id}`)).transactions.map((t) => ({ storedDate: t.date })) : [];
verdict(Boolean(april), { march: march && { period: `${march.periodStart}..${march.periodEnd}`, total: march.totalAmount }, april: april && { period: `${april.periodStart}..${april.periodEnd}`, total: april.totalAmount, lines: aprilLines } });
