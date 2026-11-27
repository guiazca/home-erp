// CON-011 (OBSERVATION, NOT a confirmed product defect): an installment purchase runs in ONE interactive transaction
// limited to 5 s (Prisma default) and recalculates every statement of the card once per installment, so its duration
// grows with the card history. LOAD DEPENDENT: with host load 12-15 on 8 CPUs the 38th sequential 120x purchase failed
// with 500 (P2028); repeated on a fresh database with load about 5, all 60 purchases succeeded (worst 3.6 s with 7080
// earlier installments). exit 1 only if a 500 is observed on this host. usage: node CON-011.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const h = await household(); const c = h.c;
const card = must(await c.post('/cards', { name: uniq('Cartao'), currency: 'EUR', closingDay: 20, dueDay: 28, creditLimit: '100000' }), 'card');
const buy = (n) => c.post('/transactions/installment-purchase', { cardId: card.id, categoryId: h.expenseCat, totalAmount: '1200.00', installmentCount: n, currency: 'EUR', purchaseDate: '2026-11-20', description: uniq('compra') });
const log = []; let failedAt = null; let movements = 0; const MAX = 60;
for (let k = 1; k <= MAX && failedAt === null; k++) {
  const r = await buy(120);
  if (k === 1 || k % 5 === 0 || r.status >= 300) log.push(`#${k} (120x, ${movements} earlier installments on the card): ${r.status} ${r.ms}ms ${r.status >= 300 ? r.json?.title : ''}`);
  if (r.status >= 500) failedAt = k; else movements += 120;
}
const after = [];
if (failedAt !== null) {
  for (const n of [120, 120, 120]) { const r = await buy(n); after.push(`retry ${n}x ${r.status} ${r.ms}ms`); }
  for (const n of [24, 12]) { const r = await buy(n); after.push(`${n}x ${r.status} ${r.ms}ms`); }
}
verdict(failedAt !== null, `${log.join('; ')}; ${after.join('; ')}`);
