import { household, sql, cardInvariants, recorder } from './lib.mjs';
const R = recorder('14-c7-c9-extra');
const h = await household();
const bank = await h.account('Banco');
R.section('C7: every surface that must show "pending settlement"');
const prov = (await h.post('/providers', { name: 'P' })).id;
const bill = await h.post('/bills', { providerId: prov, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-10', totalAmount: '100.00', currency: 'EUR' });
const debit = await h.post('/transactions/expense', { accountId: bank, categoryId: h.expCat, amount: '100.00', currency: 'EUR', date: '2026-11-05', description: 'debito' });
await h.post(`/bills/${bill.id}/payments`, { transactionId: debit.id });
const credit = await h.post('/transactions/income', { accountId: bank, categoryId: h.incCat, amount: '30.00', currency: 'EUR', date: '2026-11-08', description: 'credito' });
const lk = await h.post('/refunds/links', { creditTransactionId: credit.id, allocations: [{ expenseTransactionId: debit.id, amount: '30.00' }] });
const surfaces = async () => ({
  calendar: /Regulariza/.test((await h.get('/calendar?from=2026-11-10&to=2026-11-10')).events[0].detail ?? ''),
  comparison: (await h.get(`/bills/${bill.id}/audit`)).status,
  history: (await h.get(`/bills/history/${prov}`))[0].pendingSettlement,
  attention: (await h.get('/inbox')).filter((i) => i.subject?.id === bill.id && /Regulariza/.test(i.title)).length,
});
R.check('calendar, comparison, history, attention', { calendar: true, comparison: 'SETTLEMENT_PENDING', history: '30.000000', attention: 1 }, await surfaces());
R.check('expense report follows the money: net 70', '70.000000', (await h.get('/reports/monthly?month=2026-11-01')).expenses);
await h.post(`/bills/${bill.id}/adjustments`, { kind: 'REDUCTION', amount: '30.00' });
R.check('after the decision the warnings close', { calendar: false, comparison: 'CONFORMANT', history: '0.000000', attention: 0 }, await surfaces());
await h.post(`/refunds/links/${lk.linkIds[0]}/unlink`, { reason: 'engano' });
R.check('after unlinking: decision revoked, no pending', { calendar: false, comparison: 'CONFORMANT', history: '0.000000', attention: 0 }, await surfaces());

R.section('C9 point 3 (minimal, via import API): suggestions never link or create on their own');
const imp = async (accountId, rows) => { const b = await h.post('/imports', { accountId, filename: `f${Math.random()}.csv`, content: `date,description,amount\n${rows}\n`, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }); const p = await h.get(`/imports/${b.batchId ?? b.id}/preview`); return { id: b.batchId ?? b.id, lines: p.records ?? p.items ?? p.rows }; };
const card = await h.card('C', 20, 5);
await h.post('/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount: '300.00', currency: 'EUR', date: '2026-10-10', description: 'compra' });
await h.post('/transactions/card-payment', { cardId: card.id, fromAccountId: bank, amount: '77.00', date: '2026-10-28' });
const pays = () => sql(`select count(*) from transactions where "householdId"='${h.hid}' and status<>'CANCELLED' and kind in ('CARD_PAYMENT','EXPENSE')`)[0][0];
let x = await imp(bank, '2026-10-29,DEBITO CARTAO,-77.00'); let n = pays();
let r = await h.api.post(`/imports/${x.id}/confirm`, { selections: [{ recordId: x.lines[0].id, categoryId: h.expCat }] });
R.log(`  bank line of a recorded payment confirmed only with a category: ${r.status} ${JSON.stringify(r.json)}`);
R.check('nothing created without "it is another movement"', n, pays());
await h.post('/transactions/expense', { accountId: bank, categoryId: h.expCat, amount: '55.00', currency: 'EUR', date: '2026-10-29', description: 'pagamento registado como despesa' });
x = await imp(card.accountId, '2026-10-30,PAGAMENTO,55.00'); n = pays();
const statementId = (await h.get(`/cards/${card.id}/statements`)).find((s) => s.closingDate === '2026-10-20').id;
r = await h.api.post(`/imports/${x.id}/confirm`, { selections: [{ recordId: x.lines[0].id, cardLine: 'PAYMENT', paymentFromAccountId: bank, statementId }] });
R.log(`  card payment line while the bank already has an expense of 55: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`);
R.check('refused until the expense is cancelled', n, pays());
R.check('invariants', [], await cardInvariants(h, card));
R.done();
