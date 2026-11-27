// S10: remaining items. TRC-001 variants, holder change, TRC-014 workaround, size limits.
import { writeFileSync } from 'node:fs';
import { session, categories, bank, creditCard, upload, confirm, select, fates, postingsOf, db, must, tag, MAP } from './lib.mjs';

const c = await session();
const cats = await categories(c);
const results = {};
const only = process.env.ONLY?.split(',');
const csv = (...rows) => `date,description,amount\n${rows.join('\n')}\n`;
const up = async (acc, content, mapping = MAP) => must(await upload(c, acc, content, mapping), 'upload');
const conf = async (b, sel) => { const r = await confirm(c, b.batchId, sel); return { status: r.status, body: r.status < 300 ? r.json : (r.json?.detail ?? r.text.slice(0, 200)) }; };
const active = (acc) => postingsOf(acc).filter((p) => p.status !== 'CANCELLED');
const statements = async (card) => must(await c.get(`/cards/${card.id}/statements`), 'statements');
const buy = (card, amount, date, currency = 'EUR') => c.post('/transactions/expense', { cardId: card.id, categoryId: cats.expense, amount, currency, date, description: 'Compra' }).then((r) => must(r, 'buy'));
async function scenario(name, fn) {
  if (only && !only.includes(name)) return;
  try { results[name] = await fn(); } catch (error) { results[name] = { harnessError: error.message }; }
  console.log(`\n== ${name}\n${JSON.stringify(results[name])}`);
}

async function setup(currency = 'EUR', purchases = [['300.00', '2026-09-10']]) {
  const card = await creditCard(c, currency);
  const from = await bank(c, currency, '9000.00');
  for (const [amount, date] of purchases) await buy(card, amount, date, currency);
  const owing = (await statements(card)).filter((s) => Number(s.outstanding) > 0).sort((a, b) => a.closingDate.localeCompare(b.closingDate));
  return { card, from, owing };
}
const payments = (from) => active(from).filter((p) => p.kind === 'CARD_PAYMENT').map((p) => [p.date, p.amount, p.currency]);

await scenario('V1-brl-card', async () => {
  const s = await setup('BRL');
  const content = csv('2026-10-05,PAGAMENTO RECEBIDO,100.00');
  const out = [];
  for (let i = 0; i < 2; i++) {
    const b = await up(s.card.accountId, content);
    out.push([b.records[0].verdict, await conf(b, [{ recordId: b.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: s.from, statementId: s.owing[0].id }])]);
  }
  return { rounds: out, bankPayments: payments(s.from) };
});

await scenario('V2-linked-then-reimported-as-new', async () => {
  const s = await setup();
  must(await c.post('/transactions/card-payment', { cardId: s.card.id, fromAccountId: s.from, amount: '100.00', date: '2026-10-05', statementId: s.owing[0].id }), 'manual payment');
  const content = csv('2026-10-05,PAGAMENTO RECEBIDO,100.00');
  const a = await up(s.card.accountId, content);
  const link = await conf(a, [{ recordId: a.records[0].id, cardLine: 'PAYMENT', linkToTransactionId: a.records[0].cardCredit.existingPayment.transactionId }]);
  const b = await up(s.card.accountId, content);
  const second = await conf(b, [{ recordId: b.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: s.from, statementId: s.owing[0].id }]);
  return { link, secondPreview: [b.records[0].verdict, b.records[0].cardCredit.existingPayment], second, realPayments: 1, bankPayments: payments(s.from) };
});

await scenario('V3-fully-paid-statement', async () => {
  const content = csv('2026-10-05,PAGAMENTO RECEBIDO,300.00');
  // a) the only statement is already fully paid by the first import
  const s = await setup();
  const sel = (b, target, extra = {}) => [{ recordId: b.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: target.from, statementId: target.owing[0].id, ...extra }];
  const a = await up(s.card.accountId, content); const first = await conf(a, sel(a, s));
  const b = await up(s.card.accountId, content); const sameStatement = await conf(b, sel(b, s));
  const advance = await conf(b, [{ recordId: b.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: s.from, allowExcess: true }]);
  // b) another statement still owes: choosing it is accepted?
  const t = await setup('EUR', [['300.00', '2026-08-10'], ['400.00', '2026-09-10']]);
  const x = await up(t.card.accountId, content); const t1 = await conf(x, sel(x, t));
  const y = await up(t.card.accountId, content);
  const other = (await statements(t.card)).find((st) => Number(st.outstanding) > 0);
  const t2 = await conf(y, [{ recordId: y.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: t.from, statementId: other.id }]);
  return { onlyStatement: { first, sameStatement, asAdvanceWithAllowExcess: advance, bankPayments: payments(s.from) }, anotherOwing: { owingStatements: t.owing.length, first: t1, second: t2, bankPayments: payments(t.from) } };
});

await scenario('V4-account-holder-changed-between', async () => {
  const people = must(await c.get('/people'), 'people');
  const other = must(await c.post('/people', { displayName: `Pessoa Sintetica ${tag()}` }), 'person');
  const acc = await bank(c);
  const b = await up(acc, csv('2026-10-01,Titular mudou,-10.00'));
  const change = await c.patch(`/accounts/${acc}`, { holderPersonId: other.id });
  const result = await conf(b, select(b.records, cats));
  return {
    peopleBefore: (Array.isArray(people) ? people : people.items ?? []).length, changeStatus: change.status, result,
    previewRecordHasPerson: Object.keys(b.records[0]).filter((k) => /person|holder/i.test(k)),
    persisted: db(`select t."responsiblePersonId" responsible, a."holderPersonId" is not distinct from '${other.id}'::uuid "accountHasNewHolder" from transactions t join postings p on p."transactionId"=t.id join financial_accounts a on a.id=p."accountId" where a.id='${acc}' and t."importedRecordId" is not null`),
  };
});

await scenario('V5-trc014-workaround', async () => {
  const s = await setup('EUR', [['500.00', '2026-09-10']]);
  for (let i = 0; i < 2; i++) must(await c.post('/transactions/card-payment', { cardId: s.card.id, fromAccountId: s.from, amount: '100.00', date: '2026-10-05', statementId: s.owing[0].id }), 'pay');
  const content = csv('2026-10-05,PAG CARTAO,-100.00', '2026-10-05,PAG CARTAO,-100.00');
  const a = await up(s.from, content);
  const first = await conf(a, a.records.map((r) => ({ recordId: r.id, linkToTransactionId: r.recordedCardPayment.linkTo })));
  const b = await up(s.from, content);
  const shown = b.records.map((r) => [r.verdict, r.recordedCardPayment?.linkTo?.slice(-6) ?? null]);
  const second = await conf(b, b.records.filter((r) => r.recordedCardPayment).map((r) => ({ recordId: r.id, linkToTransactionId: r.recordedCardPayment.linkTo })));
  return { first, reupload: shown, second, bankPayments: payments(s.from).length, linesStanding: db(`select count(*)::int n from imported_records r join import_batches i on i.id=r."batchId" where i."accountId"='${s.from}' and r."isImported"`)[0].n };
});

await scenario('V6-size-limits', async () => {
  const make = (n, pad = '') => csv(...Array.from({ length: n }, (_, i) => `2026-10-01,L${i}${pad},-1.00`));
  const out = {};
  for (const [name, content] of [['rows5001', make(5001)], ['over1MBpayload', make(2000, 'x'.repeat(560))]]) {
    const acc = await bank(c);
    const r = await upload(c, acc, content);
    out[name] = { chars: content.length, status: r.status, detail: r.json?.detail, batchesStored: db(`select count(*)::int n from import_batches where "accountId"='${acc}'`)[0].n };
  }
  return out;
});

writeFileSync(new URL(only ? `../evidence/s10-rerun-${only.join('-')}.json` : '../evidence/s10-remaining.json', import.meta.url), JSON.stringify(results, null, 1));
