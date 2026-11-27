// Single-user, strictly sequential: how long does an installment purchase take as the card gains history,
// and when does it start failing with 500 (Prisma interactive transaction timeout)? usage: node installment-scale.mjs <api>
import { API, household, must, one, uniq } from './lib.mjs';
import { invariants } from './invariants.mjs';
const hh = await household(); const c = hh.c;
const buy = (cardId, n, d = '2026-11-20') => c.post('/transactions/installment-purchase', { cardId, categoryId: hh.expenseCat, totalAmount: '1200.00', installmentCount: n, currency: 'EUR', purchaseDate: d, description: uniq(`s${n}`) });
const stats = (cardId) => ({ statements: Number(one(`select count(*) from card_statements where "cardId"='${cardId}'`)), movements: Number(one(`select count(*) from transactions t join card_statements s on s.id=t."cardStatementId" where s."cardId"='${cardId}'`)) });
console.log('--- A) brand new card each time');
for (const n of [12, 24, 36, 48, 60, 72, 96, 120]) { const card = await hh.card(); const r = await buy(card.id, n); console.log(JSON.stringify({ n, status: r.status, ms: r.ms, detail: r.status >= 300 ? r.json?.detail?.replace(/\s+/g, ' ').slice(-200) : undefined })); }
console.log('--- B) same card, 12x purchases repeated (realistic household history)');
const card = await hh.card();
for (let k = 1; k <= 40; k++) { const r = await buy(card.id, 12, `2026-${String(1 + (k % 11)).padStart(2, '0')}-10`); if (k % 5 === 0 || r.status >= 300) console.log(JSON.stringify({ purchase: k, status: r.status, ms: r.ms, ...stats(card.id) })); if (r.status >= 300) break; }
console.log('--- C) card with 36 months x 25 ordinary purchases, then one installment purchase');
const old = await hh.card();
for (let m = 0; m < 36; m++) { const ym = `${2023 + Math.floor(m / 12)}-${String(1 + (m % 12)).padStart(2, '0')}`; await Promise.all(Array.from({ length: 5 }, async (_, b) => { for (let i = 0; i < 5; i++) await hh.cardExpense(old.id, '4.00', `${ym}-${String(1 + b * 5 + i).padStart(2, '0')}`); })); }
console.log(JSON.stringify(stats(old.id)));
for (const n of [1, 3, 6, 12, 24, 36]) { const r = await buy(old.id, n); console.log(JSON.stringify({ n, status: r.status, ms: r.ms })); }
const single = []; for (let i = 0; i < 5; i++) single.push((await c.post('/transactions/expense', { cardId: old.id, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date: '2026-11-20', description: uniq('one') })).ms);
console.log('single card expense ms on old card', single.join(','));
console.log('INVARIANTS', JSON.stringify(invariants(undefined, hh.id)));
