import { household, cardInvariants, sql, recorder } from './lib.mjs';
const R = recorder('04-transfers-c-decisions');
const h = await household();
const bank = await h.account('Banco'), bank2 = await h.account('Banco2');
const brl = await h.account('BancoBRL', { currency: 'BRL' });
const card = await h.card('Cartao', 20, 5), card2 = await h.card('Cartao2', 20, 5);
const brlCard = await h.card('CartaoBRL', 20, 5, { currency: 'BRL' });
const cardTypeNoCard = await h.account('tipo cartao sem cartao', { kind: 'LIABILITY', type: 'CREDIT_CARD', openingBalance: '0' });
const cardTypeNoCardBRL = await h.account('tipo cartao sem cartao BRL', { kind: 'LIABILITY', type: 'CREDIT_CARD', currency: 'BRL', openingBalance: '0' });
await h.post('/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount: '500.00', currency: 'EUR', date: '2027-01-10', description: 'compra' });
const count = () => sql(`select count(*) from transactions where "householdId"='${h.hid}' and status<>'CANCELLED'`)[0][0];
const fee = sql(`select id from categories where "householdId"='${h.hid}' and type='EXPENSE' limit 1`)[0][0];
const T = (from, to, extra = {}) => h.api.post('/transactions/transfer', { fromAccountId: from, toAccountId: to, amount: '10.00', currency: 'EUR', date: '2027-02-01', description: 't', ...extra });

R.section('C9 / C11: POST /transactions/transfer must refuse card as destination or origin');
const refused = [
  ['bank -> card', bank, card.accountId, {}],
  ['bank -> card, lowercase currency', bank, card.accountId, { currency: 'eur' }],
  ['bank -> card, receivedCurrency same, receivedAmount', bank, card.accountId, { receivedCurrency: 'eur', receivedAmount: '99' }],
  ['BRL bank -> EUR card (cross)', brl, card.accountId, { currency: 'BRL', receivedAmount: '2.00', receivedCurrency: 'EUR', exchangeRate: '0.2' }],
  ['EUR bank -> BRL card (cross)', bank, brlCard.accountId, { receivedAmount: '60.00', receivedCurrency: 'BRL' }],
  ['bank -> card with fee', bank, card.accountId, { feeAmount: '1.00', feeCategoryId: fee }],
  ['card -> bank', card.accountId, bank, {}],
  ['card -> card', card.accountId, card2.accountId, {}],
  ['card -> bank BRL (cross)', card.accountId, brl, { receivedAmount: '60.00', receivedCurrency: 'BRL' }],
  ['card-type account without card -> bank', cardTypeNoCard, bank, {}],
  ['card-type without card -> card', cardTypeNoCard, card.accountId, {}],
];
for (const [label, from, to, extra] of refused) {
  const before = count(); const r = await T(from, to, extra);
  R.check(`${label}: refused and nothing written`, [400, before], [r.status, count()]);
}
R.log('  documented exception (ADR C9): destination of card type without a card is accepted');
let r = await T(bank, cardTypeNoCard); R.check('bank -> card-type account without card accepted', 201, r.status);
r = await T(brl, cardTypeNoCard, { currency: 'BRL', receivedAmount: '2.00', receivedCurrency: 'EUR' }); R.log(`  BRL -> card-type without card (cross): ${r.status}`);

R.section('other edges that move money into / out of a card');
const benefit = (await h.post('/benefit-cards', { name: 'VR', currency: 'EUR', openingBalance: '100' })).id;
r = await h.api.post(`/benefit-cards/${benefit}/purchases`, { amount: '30', date: '2027-02-01', description: 'misto', categoryId: h.expCat, otherPayment: { accountId: card.accountId, amount: '10' } });
R.check('benefit mixed payment with card account refused', 400, r.status);
r = await h.api.post(`/benefit-cards/${benefit}/purchases`, { amount: '30', date: '2027-02-01', description: 'misto', categoryId: h.expCat, otherPayment: { accountId: cardTypeNoCard, amount: '10' } });
R.check('benefit mixed payment with card-type account refused', 400, r.status);
r = await T(card.accountId, benefit); R.check('card -> benefit card refused', 400, r.status);
r = await T(benefit, card.accountId); R.check('benefit -> card refused', 400, r.status);
r = await T(bank, card.accountId, { fromAccountId: bank, toAccountId: card.accountId.toUpperCase() }); R.check('uppercase UUID of card account as destination refused', 400, r.status); R.log('    ' + r.json?.detail);
r = await T(card.accountId.toUpperCase(), bank); R.check('uppercase UUID of card account as origin refused', 400, r.status);
r = await T(bank, bank.toUpperCase()); R.log(`  same account twice, one uppercased: HTTP ${r.status} ${r.json?.detail ?? ''}`);
if (r.status === 201) R.log('    postings: ' + JSON.stringify(sql(`select "accountId", amount from postings where "transactionId"='${r.json.id}'`)));

R.section('C6: pairing bank debit with card credit');
const mkE = (accountId, amount, date) => h.post('/transactions/expense', { accountId, categoryId: h.expCat, amount, currency: 'EUR', date, description: 'DEBITO PAGAMENTO CARTAO' });
const mkI = (accountId, amount, date) => h.post('/transactions/income', { accountId, categoryId: h.incCat, amount, currency: 'EUR', date, description: 'PAGAMENTO RECEBIDO' });
let deb = await mkE(bank, '200.00', '2027-02-03'), cred = await mkI(card.accountId, '200.00', '2027-02-03');
const cands = await h.get('/transfers/candidates?from=2027-01-01&to=2027-03-30');
const c = cands.candidates.find((x) => x.debit.transactionId === deb.id && x.credit.transactionId === cred.id);
R.check('candidate offers card payment with the oldest owing suggested', ['2027-01-20', '500.000000'], [c?.cardPayment?.statements.find((s) => s.id === c.cardPayment.suggestedStatementId)?.closingDate, c?.cardPayment?.statements[0].outstanding]);
r = await h.api.post('/transfers/pair', { debitTransactionId: deb.id, creditTransactionId: cred.id });
R.check('pair without statement refused', 400, r.status);
const stmtJan = c.cardPayment.statements[0].id;
r = await h.api.post('/transfers/pair', { debitTransactionId: deb.id, creditTransactionId: cred.id, statementId: stmtJan });
R.check('pair with statement', true, r.status < 300);
R.check('result is one CARD_PAYMENT, originals cancelled', ['CARD_PAYMENT', '2'], [sql(`select kind from transactions where id='${r.json?.transferId}'`)[0]?.[0], sql(`select count(*) from transactions where id in ('${deb.id}','${cred.id}') and status='CANCELLED'`)[0][0]]);
R.check('Jan open 300', '300.000000', (await h.get(`/cards/${card.id}/statements`)).find((s) => s.closingDate === '2027-01-20').outstanding);
R.check('invariants after pair', [], await cardInvariants(h, card));
deb = await mkE(bank, '900.00', '2027-02-04'); cred = await mkI(card.accountId, '900.00', '2027-02-04');
r = await h.api.post('/transfers/pair', { debitTransactionId: deb.id, creditTransactionId: cred.id, statementId: stmtJan });
R.check('pair above debt without confirmation refused, originals intact', [400, '0'], [r.status, sql(`select count(*) from transactions where id in ('${deb.id}','${cred.id}') and status='CANCELLED'`)[0][0]]);
r = await h.api.post('/transfers/pair', { debitTransactionId: deb.id, creditTransactionId: cred.id, statementId: stmtJan, allowExcess: true });
R.check('pair above debt with confirmation', true, r.status < 300); R.check('invariants', [], await cardInvariants(h, card));
const out = await mkE(card2.accountId, '33.00', '2027-02-05'), into = await mkI(bank2, '33.00', '2027-02-05');
r = await h.api.post('/transfers/pair', { debitTransactionId: out.id, creditTransactionId: into.id }); R.check('money leaving a card is never half of a pair', 400, r.status);
R.check('candidates never propose a card debit', 0, (await h.get('/transfers/candidates?from=2027-01-01&to=2027-03-30')).candidates.filter((x) => x.debit.transactionId === out.id).length);
const d3 = await mkE(bank, '12.00', '2027-02-06'), i3 = await mkI(cardTypeNoCard, '12.00', '2027-02-06');
r = await h.api.post('/transfers/pair', { debitTransactionId: d3.id, creditTransactionId: i3.id }); R.log(`  pair into card-type account without card: ${r.status} ${r.json?.detail ?? ''}`);

R.section('C3: older movements without a statement (legacy simulated by clearing cardStatementId in my own DB)');
const l = await h.card('Legado', 20, 5);
const old1 = await h.post('/transactions/expense', { cardId: l.id, categoryId: h.expCat, amount: '70.00', currency: 'EUR', date: '2027-01-05', description: 'antiga' });
await h.post('/transactions/expense', { cardId: l.id, categoryId: h.expCat, amount: '30.00', currency: 'EUR', date: '2027-02-05', description: 'recente' });
sql(`update transactions set "cardStatementId"=null where id='${old1.id}'; update card_statements set "totalAmount"=0, status='OPEN' where "cardId"='${l.id}' and "closingDate"='2027-01-20'`);
const listed = await h.get(`/cards/${l.id}/unassigned-movements`);
R.check('listed with before/after preview', [1, '0.000000', '70.000000'], [listed.length, listed[0]?.preview.changes[0]?.before.outstanding, listed[0]?.preview.changes[0]?.after.outstanding]);
R.check('listing did not assign anything', '', sql(`select coalesce("cardStatementId"::text,'') from transactions where id='${old1.id}'`)[0]?.[0] ?? '');
const as = await Promise.all([1, 2, 3, 4].map(() => h.api.post(`/cards/${l.id}/unassigned-movements/${old1.id}/assign`)));
R.check('4 concurrent assigns: exactly one succeeds', 1, as.filter((x) => x.status < 300).length);
R.check('revision + audit recorded once', ['1', '1'], [sql(`select count(*) from transaction_revisions where "transactionId"='${old1.id}'`)[0][0], sql(`select count(*) from audit_events where "entityId"='${old1.id}' and action='transaction.statement_assigned'`)[0][0]]);
R.check('invariants after assign', [], await cardInvariants(h, l));

R.section('C5: register refund from the card page, linking up to what the purchase accepts');
const f = await h.card('Dev', 20, 5);
const buy = await h.post('/transactions/expense', { cardId: f.id, categoryId: h.expCat, amount: '100.00', currency: 'EUR', date: '2027-03-10', description: 'compra dev' });
const ret = (amount, date, key, purchase) => h.api.post('/transactions/card-refund', { cardId: f.id, categoryId: h.incCat, amount, date, description: 'dev', idempotencyKey: key, ...(purchase ? { purchaseTransactionId: purchase } : {}) });
r = await ret('130.00', '2027-03-12', 'key-c5-000001', buy.id);
R.check('linked up to 100, 30 unidentified', ['100.000000', '30.000000'], [r.json?.linked, r.json?.unidentified]);
r = await ret('1.00', '2027-03-12', 'key-c5-000002', buy.id); R.check('fully returned purchase refuses another link, nothing written', [400, '1'], [r.status, sql(`select count(*) from transactions where "cardStatementId" in (select id from card_statements where "cardId"='${f.id}') and kind='INCOME'`)[0][0]]);
const foreign = await h.post('/transactions/expense', { cardId: card2.id, categoryId: h.expCat, amount: '9.00', currency: 'EUR', date: '2027-03-01', description: 'outro cartao' });
r = await ret('9.00', '2027-03-12', 'key-c5-000003', foreign.id); R.check('purchase of another card refused', 404, r.status);

R.section('C10: refund link chronology (effective purchase date), manual / split / card-refund');
const x = await h.card('C10', 20, 5);
const bx = await h.post('/transactions/expense', { cardId: x.id, categoryId: h.expCat, amount: '50.00', currency: 'EUR', date: '2027-04-10', description: 'compra x' });
const bx2 = await h.post('/transactions/expense', { cardId: x.id, categoryId: h.expCat, amount: '50.00', currency: 'EUR', date: '2027-04-01', description: 'compra y' });
const credit = (amount, date) => h.post('/transactions/income', { accountId: bank, categoryId: h.incCat, amount, currency: 'EUR', date, description: `credito ${date}` });
const link = (cr, alloc) => h.api.post('/refunds/links', { creditTransactionId: cr.id, allocations: alloc.map(([e, a]) => ({ expenseTransactionId: e, amount: a })) });
r = await link(await credit('10.00', '2027-04-09'), [[bx.id, '10.00']]); R.check('manual: credit one day before purchase refused', 400, r.status);
r = await link(await credit('10.00', '2027-04-10'), [[bx.id, '10.00']]); R.check('manual: same day accepted', 201, r.status);
const before = sql(`select count(*) from transaction_refund_links where "householdId"='${h.hid}'`)[0][0];
r = await link(await credit('20.00', '2027-04-05'), [[bx2.id, '10.00'], [bx.id, '10.00']]); R.check('split: one later purchase refuses all', [400, before], [r.status, sql(`select count(*) from transaction_refund_links where "householdId"='${h.hid}'`)[0][0]]);
r = await h.api.post('/transactions/card-refund', { cardId: x.id, categoryId: h.incCat, amount: '5.00', date: '2027-04-09', description: 'd', idempotencyKey: 'key-c10-00001', purchaseTransactionId: bx.id });
R.check('card-refund dated before purchase refused, nothing written', [400, '0'], [r.status, sql(`select count(*) from transactions where "householdId"='${h.hid}' and description='d' and date='2027-04-09'`)[0][0]]);
const plan = await h.post('/transactions/installment-purchase', { cardId: x.id, categoryId: h.expCat, totalAmount: '90.00', installmentCount: 3, currency: 'EUR', purchaseDate: '2027-04-15', description: 'parcelada' });
const insts = sql(`select t.id, t.date from installments i join transactions t on t."installmentId"=i.id where i."planId"='${plan.planId}' order by i.sequence`);
r = await link(await credit('30.00', '2027-04-14'), [[insts[0][0], '30.00']]); R.check('installment: credit before PURCHASE date refused', 400, r.status);
r = await link(await credit('30.00', '2027-04-15'), [[insts[2][0], '30.00']]); R.check(`installment: credit on purchase date accepted though installment is due ${insts[2][1]}`, 201, r.status);
const cr = await credit('10.00', '2027-04-02');
const cand = await h.get(`/refunds/candidates?creditId=${cr.id}`).catch((e) => ({ error: e.message }));
R.check('candidates for a 02/04 credit contain no later purchase', true, Array.isArray(cand.items) && cand.items.every((i) => i.date <= '2027-04-02' || i.installment));
R.check('linking never changed card statements', [], await cardInvariants(h, x));

R.section('C4 and C9.3 (minimal: through the import API only to verify the decisions)');
const im = await h.card('Imp', 20, 5);
await h.post('/transactions/expense', { cardId: im.id, categoryId: h.expCat, amount: '300.00', currency: 'EUR', date: '2027-01-10', description: 'compra' });
const batch = await h.post('/imports', { accountId: im.accountId, filename: 'x.csv', content: 'date,description,amount\n2027-01-25,PAGAMENTO,120.00\n2027-01-26,ESTORNO LOJA,15.00\n', mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
const prev = await h.get(`/imports/${batch.batchId ?? batch.id}/preview`);
const lines = prev.records ?? prev.items ?? prev.rows;
R.log('  preview line keys: ' + Object.keys(lines[0]).join(','));
R.log('  suggestions: ' + JSON.stringify(lines.map((l) => [l.description, l.cardLine?.suggestion?.kind ?? l.suggestion?.kind ?? l.cardLineSuggestion?.kind ?? null])));
const conf = await h.api.post(`/imports/${batch.batchId ?? batch.id}/confirm`, { selections: lines.map((l) => ({ recordId: l.recordId ?? l.id, categoryId: h.incCat })) });
R.log(`  confirm positive lines without choice: ${conf.status} ${JSON.stringify(conf.json).slice(0, 300)}`);
R.check('C4: without a choice nothing is imported on the card', '0', sql(`select count(*) from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${im.accountId}' and t.kind in ('INCOME','CARD_PAYMENT')`)[0][0]);
await h.post('/transactions/card-payment', { cardId: im.id, fromAccountId: bank, amount: '77.00', date: '2027-01-28' });
const b2 = await h.post('/imports', { accountId: bank, filename: 'y.csv', content: 'date,description,amount\n2027-01-29,DEBITO CARTAO,-77.00\n', mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
const p2 = await h.get(`/imports/${b2.batchId ?? b2.id}/preview`);
const l2 = (p2.records ?? p2.items ?? p2.rows)[0];
R.log('  C9.3 bank line of an already recorded payment: ' + JSON.stringify(l2).slice(0, 600));
R.done();
