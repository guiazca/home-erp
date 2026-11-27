// IMP-011 via values the screen really sends: two bank lines are offered a link to the same single card payment.
import { world, csv, balance, must, log, sql } from './lib.mjs';
const w = await world('s11b'); const card = await w.card();
must(await w.c.post('/transactions/expense', { cardId: card.id, categoryId: w.exp, amount: '250.00', currency: 'EUR', date: '2026-10-10', description: 'COMPRA' }));
must(await w.c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: w.bank, amount: '100.00', date: '2026-10-28' }));
const p = await w.preview(csv(['2026-10-28;DEBITO CARTAO A;-100.00', '2026-10-29;DEBITO CARTAO B;-100.00']));
log('suggestions', p.records.map((r) => r.recordedCardPayment));
log('LINK both ->', must(await w.confirm(p.batchId, p.records.map((r) => ({ recordId: r.id, linkToTransactionId: r.recordedCardPayment.linkTo })))), balance(w.bank));
