// T1 (XCI-001): the same card-statement payment line can create two card payments.
// usage: node T1.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, out, finish } from '../lib/h.mjs';
hardTimeout(120_000);
const { c, expense, income } = await setup(base(), 't1');
const bank = await bankAccount(c, 'Banco', 'EUR', '5000.00');

async function newCard(name) {
  must(await c.post('/cards', { name, currency: 'EUR', closingDay: 5, dueDay: 15 }));
  const card = must(await c.get('/cards')).find((x) => x.name === name);
  must(await c.post('/transactions/expense', { cardId: card.id, categoryId: expense, amount: '300.00', currency: 'EUR', date: '2026-10-01', description: 'Compra sintetica' }));
  const st = must(await c.get(`/cards/${card.id}/statements`)).find((s) => Number(s.outstanding) === 300);
  return { ...card, statementId: st.id };
}
const state = async (card) => ({
  bank: await accountBalance(c, bank),
  statements: must(await c.get(`/cards/${card.id}/statements`)).map((s) => ({ closing: s.closingDate, total: s.total, paid: s.paidAmount ?? s.paid, outstanding: s.outstanding })),
});
const FILE = 'date;description;amount\n10/10/2026;PAGAMENTO RECEBIDO;100,00\n';
const pay = (rec, card) => [{ recordId: rec.id, cardLine: 'PAYMENT', paymentFromAccountId: bank, statementId: card.statementId }];

// A. Same file loaded again AFTER the first confirmation (what a person does with an overlapping export).
const a = await newCard('Cartao A');
const before = await accountBalance(c, bank);
const a1 = await upload(c, a.accountId, FILE);
out('A first confirm', must(await confirm(c, a1.batchId, pay(a1.records[0], a))));
const a2 = await upload(c, a.accountId, FILE);
const r2 = a2.records[0];
out('A reload preview', { verdict: r2.verdict, reason: r2.duplicateReason, recordedPaymentOffered: r2.cardCredit?.existingPayment ?? null, suggestion: r2.cardCredit?.suggestion?.kind ?? null });
// Exactly what the web sends for a card line with kind PAYMENT and no existing payment: no separateMovement.
const res2 = must(await confirm(c, a2.batchId, pay(r2, a)));
out('A second confirm (no separateMovement)', res2);
const sa = await state(a); out('A state', sa);
const paidTwiceA = res2.imported === 1;

// B. Two previews opened before either confirmation (two tabs / upload retried), confirmed one after the other.
const b = await newCard('Cartao B');
const b1 = await upload(c, b.accountId, FILE);
const b2 = await upload(c, b.accountId, FILE);
out('B previews', [b1.records[0].verdict, b2.records[0].verdict]);
const rb1 = must(await confirm(c, b1.batchId, pay(b1.records[0], b)));
const rb2 = must(await confirm(c, b2.batchId, pay(b2.records[0], b)));
out('B confirms', [rb1, rb2]);
out('B state', await state(b));

// C. Same, both confirmations in parallel, 5 trials on 5 cards.
let doubled = 0;
for (let i = 0; i < 5; i++) {
  const k = await newCard(`Cartao C${i}`);
  const p = await upload(c, k.accountId, FILE);
  const q = await upload(c, k.accountId, FILE);
  const rs = (await Promise.all([confirm(c, p.batchId, pay(p.records[0], k)), confirm(c, q.batchId, pay(q.records[0], k))])).map((r) => must(r));
  if (rs[0].imported + rs[1].imported === 2) doubled++;
}
out('C parallel confirmations that created two payments', `${doubled} of 5`);

// CONTROL 1: the same card line booked as REFUND is protected on reload.
const d = await newCard('Cartao D');
const refund = (rec) => [{ recordId: rec.id, cardLine: 'REFUND', categoryId: income }];
const d1 = await upload(c, d.accountId, 'date;description;amount\n10/10/2026;DEVOLUCAO LOJA;40,00\n');
out('CONTROL refund first', must(await confirm(c, d1.batchId, refund(d1.records[0]))));
const d2 = await upload(c, d.accountId, 'date;description;amount\n10/10/2026;DEVOLUCAO LOJA;40,00\n');
out('CONTROL refund reload', must(await confirm(c, d2.batchId, refund(d2.records[0]))));

// CONTROL 2: a payment typed by hand that holds no card line IS refused as a new payment.
const e = await newCard('Cartao E');
must(await c.post('/transactions/card-payment', { cardId: e.id, fromAccountId: bank, amount: '100.00', date: '2026-10-10', statementId: e.statementId }));
const e1 = await upload(c, e.accountId, FILE);
out('CONTROL manual payment then import as new', must(await confirm(c, e1.batchId, pay(e1.records[0], e))));

// CONTROL 3: the very same batch confirmed twice in parallel creates one payment.
const f = await newCard('Cartao F');
const f1 = await upload(c, f.accountId, FILE);
const same = (await Promise.all([confirm(c, f1.batchId, pay(f1.records[0], f)), confirm(c, f1.batchId, pay(f1.records[0], f))])).map((r) => r.json);
out('CONTROL same batch twice', same);

// SCOPE: the line paid the statement in FULL (nothing outstanding on it afterwards).
const g = await newCard('Cartao G');
const FULL = 'date;description;amount\n10/10/2026;PAGAMENTO RECEBIDO;300,00\n';
const g1 = await upload(c, g.accountId, FULL);
must(await confirm(c, g1.batchId, pay(g1.records[0], g)));
const g2 = await upload(c, g.accountId, FULL);
out('G full payment, reload, same statement', must(await confirm(c, g2.batchId, pay(g2.records[0], g))));
const g3 = await upload(c, g.accountId, FULL);
const bankBeforeG = await accountBalance(c, bank);
out('G full payment, reload as "Antecipado" + allowExcess', must(await confirm(c, g3.batchId, [{ recordId: g3.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: bank, allowExcess: true }])));
out('G bank before/after', [bankBeforeG, await accountBalance(c, bank)]);
// H: payment typed by hand, card line LINKED to it, then the next (overlapping) export is loaded.
const h = await newCard('Cartao H');
must(await c.post('/transactions/card-payment', { cardId: h.id, fromAccountId: bank, amount: '100.00', date: '2026-10-10', statementId: h.statementId }));
const h1 = await upload(c, h.accountId, FILE);
out('H link to the manual payment', must(await confirm(c, h1.batchId, [{ recordId: h1.records[0].id, cardLine: 'PAYMENT', linkToTransactionId: h1.records[0].cardCredit.existingPayment.transactionId }])));
const h2 = await upload(c, h.accountId, FILE);
const bankBeforeH = await accountBalance(c, bank);
out('H reload preview', { verdict: h2.records[0].verdict, recordedPaymentOffered: h2.records[0].cardCredit.existingPayment });
out('H reload confirmed as new payment', must(await confirm(c, h2.batchId, pay(h2.records[0], h))));
out('H bank before/after', [bankBeforeH, await accountBalance(c, bank)]);

// Recovery: the duplicate can be cancelled by hand.
const dups = must(await c.get('/transactions?from=2026-10-10&to=2026-10-10'));
const rows = (dups.items ?? dups.data ?? dups).filter((t) => t.kind === 'CARD_PAYMENT' && t.status !== 'CANCELLED' && t.date === '2026-10-10');
if (rows.length) { const bb = await accountBalance(c, bank); const del = await c.del(`/transactions/${rows[0].id}`, { reason: 'Pagamento duplicado' }); out('RECOVERY cancel one payment', [del.status, bb, await accountBalance(c, bank)]); }

out('bank balance before all / after A', [before, sa.bank]);
const paidOnA = sa.statements.reduce((n, s) => n + Number(s.paid ?? 0), 0);
finish(paidTwiceA, `one bank line of 100.00 loaded twice: second confirm imported=${res2.imported}; bank went ${before} -> ${sa.bank}; paid on statements=${paidOnA}`);
