// S8: field-by-field comparison for the two confirmation paths the random run does not cover.
import { writeFileSync } from 'node:fs';
import { session, categories, bank, creditCard, upload, confirm, db, must } from './lib.mjs';

const c = await session();
const cats = await categories(c);
const persisted = (batchId) => db(`select r."parsedDate"::text "lineDate", r."parsedAmount"::text "lineAmount", r."parsedDescription" "lineDescription",
  t.kind::text kind, t.date::text date, t.description, t."responsiblePersonId" person,
  (select p.amount::text from postings p where p."transactionId"=t.id and p."accountId"=b."accountId") amount,
  (select count(*)::int from postings p where p."transactionId"=t.id and p."categoryId" is not null) "categoryLines"
  from imported_records r join import_batches b on b.id=r."batchId"
  left join imported_record_links l on l."importedRecordId"=r.id
  join transactions t on t."importedRecordId"=r.id or t.id=l."transactionId" where r."batchId"='${batchId}'`);
const out = {};
const card = await creditCard(c); const from = await bank(c);
must(await c.post('/transactions/expense', { cardId: card.id, categoryId: cats.expense, amount: '300.00', currency: 'EUR', date: '2026-09-10', description: 'Compra' }), 'buy');
const st = must(await c.get(`/cards/${card.id}/statements`), 'st').find((s) => Number(s.outstanding) > 0);
const a = must(await upload(c, card.accountId, 'date,description,amount\n2026-10-05,PAGAMENTO REF 998877,100.00\n'), 'up');
must(await confirm(c, a.batchId, [{ recordId: a.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: from, statementId: st.id }]), 'confirm');
out.newCardPayment = persisted(a.batchId);
const manual = must(await c.post('/transactions/expense', { accountId: from, categoryId: cats.expense, amount: '44.00', currency: 'EUR', date: '2026-10-01', description: 'Texto escrito a mao' }), 'manual');
const b = must(await upload(c, from, 'date,description,amount\n2026-10-03,COMPRA 1234 LOJA,-44.00\n'), 'up2');
out.linkPreview = b.records[0].linkCandidate;
must(await confirm(c, b.batchId, [{ recordId: b.records[0].id, linkToTransactionId: manual.id }]), 'link');
out.linked = persisted(b.batchId);
console.log(JSON.stringify(out));
writeFileSync(new URL('../evidence/s8-payment-and-link-fields.json', import.meta.url), JSON.stringify(out, null, 1));
