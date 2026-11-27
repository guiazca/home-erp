// Identical POSTs in parallel for every creating route. usage: node dblclick.mjs <api> [rounds] [parallel]
import { API, household, burst, tally, ok, must, uniq, today, sql, one, client, PASSWORD } from './lib.mjs';
import { invariants } from './invariants.mjs';
const ROUNDS = Number(process.argv[3] ?? 5), N = Number(process.argv[4] ?? 2);
const hh = await household();
const c = hh.c;
const A = await hh.account('Banco A'), B = await hh.account('Banco B');
const CARD = await hh.card('Cartao DC');
const H = hh.id;
const count = (table, where = `"householdId"='${H}'`) => Number(one(`select count(*) from ${table} where ${where}`));
const date = today();
const future = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
const prov = async () => must(await c.post('/providers', { name: uniq('prov') }), 'prov').id;
const bill = async (extra = {}) => must(await c.post('/bills', { providerId: await prov(), periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '50.00', currency: 'EUR', ...extra }), 'bill').id;

// each entry: route, setup(round) -> {req(i), count()}
const T = [];
const add = (route, table, setup, where) => T.push({ route, table, setup, where });
const simple = (route, table, path, body, where) => add(route, table, async () => { const b = typeof body === 'function' ? await body() : body; return { req: () => c.post(path, b) }; }, where);

simple('POST /accounts', 'financial_accounts', '/accounts', () => ({ name: uniq('dup-acc'), kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }));
simple('POST /categories (root)', 'categories', '/categories', () => ({ name: uniq('dup-cat'), type: 'EXPENSE' }));
add('POST /categories (child)', 'categories', async () => { const parent = must(await c.post('/categories', { name: uniq('par'), type: 'EXPENSE' }), 'parent').id; const b = { name: uniq('child'), type: 'EXPENSE', parentId: parent }; return { req: () => c.post('/categories', b) }; });
add('POST /cards', 'cards', async () => { const b = { name: uniq('dup-card'), currency: 'EUR', closingDay: 10, dueDay: 20 }; return { req: () => c.post('/cards', b) }; });
simple('POST /transactions/expense', 'transactions', '/transactions/expense', () => ({ accountId: A, categoryId: hh.expenseCat, amount: '12.34', currency: 'EUR', date, description: uniq('d') }));
simple('POST /transactions/expense (new merchant)', 'transactions', '/transactions/expense', () => ({ accountId: A, categoryId: hh.expenseCat, amount: '12.34', currency: 'EUR', date, description: uniq('d'), merchantName: uniq('Loja') }));
simple('POST /transactions/expense (card, new cycle)', 'transactions', '/transactions/expense', (() => { let m = 0; return () => ({ cardId: CARD.id, categoryId: hh.expenseCat, amount: '5.00', currency: 'EUR', date: `20${30 + (m++ % 60)}-03-05`, description: uniq('d') }); })());
simple('POST /transactions/income', 'transactions', '/transactions/income', () => ({ accountId: A, categoryId: hh.incomeCat, amount: '99.99', currency: 'EUR', date, description: uniq('d') }));
simple('POST /transactions/transfer', 'transactions', '/transactions/transfer', () => ({ fromAccountId: A, toAccountId: B, amount: '7.00', currency: 'EUR', date, description: uniq('d') }));
add('POST /transactions/card-payment (partial, no key)', 'transactions', async () => { const card = await hh.card(); await hh.cardExpense(card.id, '100.00'); return { req: () => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '40.00', date }) }; });
add('POST /transactions/card-payment (full, no key)', 'transactions', async () => { const card = await hh.card(); await hh.cardExpense(card.id, '100.00'); return { req: () => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '100.00', date }) }; });
add('POST /transactions/card-payment (same idempotencyKey)', 'transactions', async () => { const card = await hh.card(); await hh.cardExpense(card.id, '100.00'); const k = uniq('key-12345678'); return { req: () => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '150.00', allowExcess: true, idempotencyKey: k, date }) }; });
add('POST /transactions/card-refund (same key)', 'transactions', async () => { const card = await hh.card(); const p = await hh.cardExpense(card.id, '100.00'); const k = uniq('key-12345678'); const b = { cardId: card.id, categoryId: hh.incomeCat, amount: '30.00', date, description: uniq('r'), purchaseTransactionId: p.id, idempotencyKey: k }; return { req: () => c.post('/transactions/card-refund', b) }; });
add('POST /transactions/installment-purchase', 'installment_plans', async () => { const b = { cardId: CARD.id, categoryId: hh.expenseCat, totalAmount: '120.00', installmentCount: 6, currency: 'EUR', purchaseDate: date, description: uniq('inst') }; return { req: () => c.post('/transactions/installment-purchase', b) }; });
add('POST /transactions/installment-purchase (new card, new merchant)', 'installment_plans', async () => { const card = await hh.card(); const b = { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '120.00', installmentCount: 24, currency: 'EUR', purchaseDate: date, description: uniq('inst'), merchantName: uniq('M') }; return { req: () => c.post('/transactions/installment-purchase', b) }; });
simple('POST /providers', 'providers', '/providers', () => ({ name: uniq('dup-prov') }));
add('POST /providers (case differs)', 'providers', async () => { const n = uniq('CaseProv'); return { req: (i) => c.post('/providers', { name: i % 2 ? n.toUpperCase() : n.toLowerCase() }) }; });
add('POST /contracts', 'contracts', async () => { const b = { providerId: await prov(), name: uniq('ctr'), currency: 'EUR', startDate: '2026-01-01', contractedAmount: '30.00' }; return { req: () => c.post('/contracts', b) }; });
add('POST /bills', 'bills', async () => { const b = { providerId: await prov(), billNumber: uniq('FT'), periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '50.00', currency: 'EUR' }; return { req: () => c.post('/bills', b) }; });
add('POST /bills/{id}/payments', 'bill_payments', async () => { const id = await bill(); const tx = await hh.expense(A, '50.00'); return { req: () => c.post(`/bills/${id}/payments`, { transactionId: tx }) }; });
add('POST /bills/{id}/adjustments', 'bill_adjustments', async () => { const id = await bill(); const tx = await hh.expense(A, '50.00'); must(await c.post(`/bills/${id}/payments`, { transactionId: tx }), 'pay'); const cr = await hh.income(A, '20.00'); must(await c.post('/refunds/links', { creditTransactionId: cr, allocations: [{ expenseTransactionId: tx, amount: '20.00' }] }), 'link'); return { req: () => c.post(`/bills/${id}/adjustments`, { kind: 'REDUCTION', amount: '10.00' }) }; });
add('POST /bills/{id}/analyse', 'discrepancies', async () => { const p = await prov(); const mk = async (m, amt) => must(await c.post('/bills', { providerId: p, periodStart: `2026-${m}-01`, periodEnd: `2026-${m}-28`, issueDate: `2026-${m}-28`, dueDate: `2026-${m}-28`, totalAmount: amt, currency: 'EUR' }), 'b').id; await mk('08', '10.00'); const id = await mk('09', '40.00'); return { req: () => c.post(`/bills/${id}/analyse`, {}) }; });
add('POST /bills/{id}/audit', 'discrepancies', async () => { const p = await prov(); const ct = must(await c.post('/contracts', { providerId: p, name: uniq('ctr'), currency: 'EUR', startDate: '2026-01-01', contractedAmount: '30.00' }), 'ct').id; const id = must(await c.post('/bills', { providerId: p, contractId: ct, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '55.00', currency: 'EUR' }), 'b').id; return { req: () => c.post(`/bills/${id}/audit`, {}) }; });
add('POST /contracts/{id}/debits/{tx}/audit', 'discrepancies', async () => { const p = await prov(); const ct = must(await c.post('/contracts', { providerId: p, name: uniq('ctr'), currency: 'EUR', startDate: '2026-01-01', contractedAmount: '30.00' }), 'ct').id; const tx = await hh.expense(A, '55.00'); return { req: () => c.post(`/contracts/${ct}/debits/${tx}/audit`, {}) }; });
add('POST /refunds/links', 'transaction_refund_links', async () => { const e = await hh.expense(A, '100.00'); const cr = await hh.income(A, '60.00'); return { req: () => c.post('/refunds/links', { creditTransactionId: cr, allocations: [{ expenseTransactionId: e, amount: '25.00' }] }) }; });
add('POST /calendar/events (no key)', 'calendar_events', async () => { const b = { title: uniq('ev'), startDate: future(10) }; return { req: () => c.post('/calendar/events', b) }; });
add('POST /calendar/events (same key)', 'calendar_events', async () => { const b = { title: uniq('ev'), startDate: future(10), idempotencyKey: uniq('evkey-123456') }; return { req: () => c.post('/calendar/events', b) }; });
add('PUT /calendar/events/{id}/occurrences/{date}', 'audit_events', async () => { const d = future(10); const id = must(await c.post('/calendar/events', { title: uniq('ev'), startDate: d, frequency: 'MONTHLY' }), 'ev').id; return { req: () => c.put(`/calendar/events/${id}/occurrences/${d}`, { status: 'PAID' }) }; }, `"householdId"='${H}' and action='calendar.occurrence_changed'`);
add('POST /recurring', 'recurring_rules', async () => { const b = { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: future(3), expectedAmount: '10.00', accountId: A }; return { req: () => c.post('/recurring', b) }; });
add('POST /recurring/{id}/generate', 'expected_charges', async () => { const id = must(await c.post('/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: future(3) }), 'r').id; sql(`delete from expected_charges where "ruleId"='${id}'`); return { req: () => c.post(`/recurring/${id}/generate`, {}) }; }, `true`);
add('POST /inbox/run-checks (missing charge)', 'review_items', async () => { const id = must(await c.post('/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: future(3), toleranceDays: 0 }), 'r').id; sql(`insert into expected_charges(id,"ruleId","dueDate",currency,status,"updatedAt") values (gen_random_uuid(),'${id}','2026-10-01','EUR','EXPECTED',now())`); return { req: () => c.post('/inbox/run-checks', {}) }; });
add('POST /recurring/charges/{id}/match', 'discrepancies', async () => { const id = must(await c.post('/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: future(3), expectedAmount: '10.00' }), 'r').id; const ch = one(`select id from expected_charges where "ruleId"='${id}' order by "dueDate" limit 1`); const tx = await hh.expense(A, '30.00'); return { req: () => c.post(`/recurring/charges/${ch}/match`, { transactionId: tx }) }; });
add('POST /recurring/charges/{id}/dismiss', 'audit_events', async () => { const id = must(await c.post('/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: future(3) }), 'r').id; const ch = one(`select id from expected_charges where "ruleId"='${id}' order by "dueDate" limit 1`); return { req: () => c.post(`/recurring/charges/${ch}/dismiss`, { reason: 'sintetico' }) }; }, `"householdId"='${H}' and action='recurring.charge_dismissed'`);
add('PUT /budgets/limits (new month)', 'budget_lines', (() => { let m = 0; return async () => { const month = `20${40 + (m++ % 50)}-05-01`; return { req: () => c.put('/budgets/limits', { month, categoryId: hh.expenseCat, currency: 'EUR', plannedAmount: '100.00' }) }; }; })(), `true`);
simple('POST /investments/portfolios', 'investment_portfolios', '/investments/portfolios', () => ({ name: uniq('pf') }));
simple('POST /investments/assets', 'investment_assets', '/investments/assets', () => ({ assetClass: 'ACAO', code: ('T' + Math.random().toString(36).slice(2, 9)).toUpperCase(), name: uniq('asset') }));
add('POST /investments/assets (sem código)', 'investment_assets', async () => { const b = { assetClass: 'CDB', name: uniq('cdb'), issuer: 'Banco Sintético' }; return { req: () => c.post('/investments/assets', b) }; });
simple('POST /benefit-cards', 'financial_accounts', '/benefit-cards', () => ({ name: uniq('ben'), currency: 'EUR' }));
const benefit = async () => { const id = must(await c.post('/benefit-cards', { name: uniq('ben'), currency: 'EUR', openingBalance: '500.00' }), 'ben').id; return id; };
add('POST /benefit-cards/{id}/top-ups (no key)', 'transactions', async () => { const id = await benefit(); return { req: () => c.post(`/benefit-cards/${id}/top-ups`, { amount: '50.00', date }) }; });
add('POST /benefit-cards/{id}/top-ups (same key)', 'transactions', async () => { const id = await benefit(); const k = uniq('bk-12345678').replace(/[^A-Za-z0-9_-]/g, ''); return { req: () => c.post(`/benefit-cards/${id}/top-ups`, { amount: '50.00', date, idempotencyKey: k }) }; });
add('POST /benefit-cards/{id}/purchases (no key)', 'transactions', async () => { const id = await benefit(); const b = { amount: '9.00', date, description: uniq('b'), categoryId: hh.expenseCat }; return { req: () => c.post(`/benefit-cards/${id}/purchases`, b) }; });
add('POST /benefit-cards/{id}/purchases (same key)', 'transactions', async () => { const id = await benefit(); const b = { amount: '9.00', date, description: uniq('b'), categoryId: hh.expenseCat, idempotencyKey: uniq('bk-12345678').replace(/[^A-Za-z0-9_-]/g, '') }; return { req: () => c.post(`/benefit-cards/${id}/purchases`, b) }; });
add('POST /benefit-cards/{id}/purchases/{p}/reversals (no key)', 'transactions', async () => { const id = await benefit(); const p = must(await c.post(`/benefit-cards/${id}/purchases`, { amount: '90.00', date, description: uniq('b'), categoryId: hh.expenseCat }), 'p'); const pid = p.id ?? p.transactionId ?? one(`select id from transactions where "householdId"='${H}' order by "createdAt" desc limit 1`); return { req: () => c.post(`/benefit-cards/${id}/purchases/${pid}/reversals`, { amount: '10.00', date }) }; });
add('POST /people', 'people', async () => { const b = { displayName: uniq('pp') }; return { req: () => c.post('/people', b) }; });
add('POST /exchange-rates', 'reporting_rates', (() => { let d = 0; return async () => { const b = { fromCurrency: 'EUR', toCurrency: 'BRL', rate: '6.100000', referenceDate: `2025-${String(1 + (d % 12)).padStart(2, '0')}-${String(1 + (d++ % 27)).padStart(2, '0')}`, source: 'fonte sintética' }; return { req: () => c.post('/exchange-rates', b) }; }; })());
add('POST /categorization/rules', 'categorization_rules', async () => { const b = { pattern: uniq('PADRAO'), categoryId: hh.expenseCat }; return { req: () => c.post('/categorization/rules', b) }; });
add('POST /imports (preview)', 'import_batches', async () => { const content = `date,description,amount\n2026-11-01,${uniq('linha')},-10.00\n`; return { req: () => c.post('/imports', { accountId: A, filename: 'x.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }) }; });
add('POST /imports/{id}/confirm', 'transactions', async () => { const acc = await hh.account(); const content = `date,description,amount\n2026-11-01,${uniq('l1')},-10.00\n2026-11-02,${uniq('l2')},-11.00\n2026-11-03,${uniq('l3')},-12.00\n`; const p = must(await c.post('/imports', { accountId: acc, filename: 'x.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }), 'imp'); const recs = sql(`select id from imported_records where "batchId"='${p.batchId}'`).map((r) => r[0]); return { req: () => c.post(`/imports/${p.batchId}/confirm`, { selections: recs.map((id) => ({ recordId: id, categoryId: hh.expenseCat })) }) }; });
add('POST /transfers/pair', 'transactions', async () => { const e = await hh.expense(A, '33.00'); const i = await hh.income(B, '33.00'); return { req: () => c.post('/transfers/pair', { debitTransactionId: e, creditTransactionId: i }) }; });
add('POST /invites', 'household_invites', async () => { const b = { email: `${uniq('inv')}@exemplo.local` }; return { req: () => c.post('/invites', b) }; });
add('POST /cards/{id}/unassigned-movements/{tx}/assign', 'transaction_revisions', async () => { const card = await hh.card(); const e = await hh.cardExpense(card.id, '15.00'); sql(`update transactions set "cardStatementId"=null where id='${e.id}'`); sql(`update card_statements set "totalAmount"=0 where "cardId"='${card.id}'`); return { req: () => c.post(`/cards/${card.id}/unassigned-movements/${e.id}/assign`, {}) }; }, `true`);

const results = [];
for (const t of T) {
  if (process.env.ONLY && !t.route.includes(process.env.ONLY)) continue;
  const rec = { route: t.route, parallel: N, rounds: 0, rowsPerRound: {}, statuses: {}, errors: {} };
  for (let round = 0; round < ROUNDS; round++) {
    let s;
    try { s = await t.setup(round); } catch (e) { rec.errors[`SETUP ${e.message}`] = 1; break; }
    const where = t.where ?? (['expected_charges', 'budget_lines', 'transaction_revisions'].includes(t.table) ? 'true' : `"householdId"='${H}'`);
    const before = count(t.table, where);
    const rs = await burst(N, (i) => s.req(i));
    const delta = count(t.table, where) - before;
    rec.rounds++;
    rec.rowsPerRound[delta] = (rec.rowsPerRound[delta] ?? 0) + 1;
    for (const r of rs) {
      rec.statuses[r.status] = (rec.statuses[r.status] ?? 0) + 1;
      if (!ok(r)) { const k = `${r.status} ${r.json?.detail ?? r.text.slice(0, 120)}`; rec.errors[k] = (rec.errors[k] ?? 0) + 1; }
    }
  }
  results.push(rec);
  console.log(JSON.stringify(rec));
}
const v = invariants(undefined, H);
console.log('INVARIANTS', JSON.stringify(v));
