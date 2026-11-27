// Concurrent pairs/groups with seeded start jitter. usage: node races.mjs <api> [rounds] [seed]; ONLY=substr
import { household, must, uniq, today, sql, one, rng, ok } from './lib.mjs';
import { invariants, movementsAfterArchive } from './invariants.mjs';
const ROUNDS = Number(process.argv[3] ?? 20), SEED = Number(process.argv[4] ?? 20261126);
const rand = rng(SEED);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Runs the thunks with random 0..maxMs offsets. */
const race = (thunks, maxMs = 12) => Promise.all(thunks.map(async (t) => { await sleep(Math.floor(rand() * maxMs)); return t(); }));
const st = (rs) => rs.map((r) => r.status).join('/');
const date = today();
const future = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
let hh, c, A, B, H;
async function fresh() { hh = await household(); c = hh.c; H = hh.id; A = await hh.account('A'); B = await hh.account('B'); }
const S = {};
const bill = async (amount = '50.00', extra = {}) => { const p = extra.providerId ?? must(await c.post('/providers', { name: uniq('prov') }), 'prov').id; return must(await c.post('/bills', { providerId: p, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: amount, currency: 'EUR', ...extra }), 'bill').id; };
const link = (cr, e, a) => c.post('/refunds/links', { creditTransactionId: cr, allocations: [{ expenseTransactionId: e, amount: a }] });

// ---------- scenarios: each returns {outcome, violations[]} ----------
S['two card payments (random amounts, 4 parallel)'] = async () => {
  const card = await hh.card(); await hh.cardExpense(card.id, '100.00');
  const amounts = [0, 1, 2, 3].map(() => (20 + Math.floor(rand() * 80)).toFixed(2));
  const rs = await race(amounts.map((a) => () => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: a, date })));
  const paid = Number(one(`select coalesce(sum(p.amount),0) from transactions t join postings p on p."transactionId"=t.id join cards k on k."accountId"=p."accountId" where k.id='${card.id}' and t.kind='CARD_PAYMENT'`));
  return { outcome: st(rs), violations: paid > 100 ? [`over-payment ${paid}`] : [], statuses: rs };
};
S['two card payments on two statements without statementId'] = async () => {
  const card = await hh.card(); await hh.cardExpense(card.id, '50.00', '2026-09-05'); await hh.cardExpense(card.id, '50.00', '2026-10-05');
  const rs = await race([0, 1, 2].map(() => () => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '50.00', date })));
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['pay vs cancel purchase'] = async () => {
  const card = await hh.card(); const p = await hh.cardExpense(card.id, '100.00');
  const rs = await race([() => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '100.00', date }), () => c.del(`/transactions/${p.id}`, { reason: 'sintetico' })]);
  return { outcome: st(rs), violations: [], statuses: rs, note: 'payment kept as credit if both succeed' };
};
S['pay vs cancel previous payment vs purchase'] = async () => {
  const card = await hh.card(); await hh.cardExpense(card.id, '100.00');
  const first = must(await c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '60.00', date }), 'p').id;
  const rs = await race([() => c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: '40.00', date }), () => c.del(`/transactions/${first}`, { reason: 'sintetico' }), () => c.post('/transactions/expense', { cardId: card.id, categoryId: hh.expenseCat, amount: '7.00', currency: 'EUR', date, description: uniq('x') }), () => c.post('/transactions/installment-purchase', { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '31.00', installmentCount: 3, currency: 'EUR', purchaseDate: date, description: uniq('i') })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['two cancels of one movement'] = async () => {
  const e = await hh.expense(A); const rs = await race([() => c.del(`/transactions/${e}`, { reason: 'um motivo' }), () => c.del(`/transactions/${e}`, { reason: 'outro motivo' })]);
  return { outcome: st(rs), violations: rs.filter(ok).length !== 1 ? ['not exactly one success'] : [], statuses: rs };
};
S['two benefit reversals exceeding purchase'] = async () => {
  const id = must(await c.post('/benefit-cards', { name: uniq('ben'), currency: 'EUR', openingBalance: '500.00' }), 'ben').id;
  must(await c.post(`/benefit-cards/${id}/purchases`, { amount: '90.00', date, description: uniq('b'), categoryId: hh.expenseCat }), 'p');
  const pid = one(`select t.id from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${id}' and t.kind='EXPENSE'`);
  const rs = await race([0, 1, 2].map(() => () => c.post(`/benefit-cards/${id}/purchases/${pid}/reversals`, { amount: '60.00', date })));
  return { outcome: st(rs), violations: rs.filter(ok).length > 1 ? ['over-reversal'] : [], statuses: rs };
};
S['benefit reversal vs cancel purchase'] = async () => {
  const id = must(await c.post('/benefit-cards', { name: uniq('ben'), currency: 'EUR', openingBalance: '500.00' }), 'ben').id;
  must(await c.post(`/benefit-cards/${id}/purchases`, { amount: '90.00', date, description: uniq('b'), categoryId: hh.expenseCat }), 'p');
  const pid = one(`select t.id from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${id}' and t.kind='EXPENSE'`);
  const rs = await race([() => c.post(`/benefit-cards/${id}/purchases/${pid}/reversals`, { amount: '60.00', date }), () => c.del(`/transactions/${pid}`, { reason: 'sintetico' })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['benefit purchases draining balance'] = async () => {
  const id = must(await c.post('/benefit-cards', { name: uniq('ben'), currency: 'EUR', openingBalance: '100.00' }), 'ben').id;
  const rs = await race([0, 1, 2, 3].map(() => () => c.post(`/benefit-cards/${id}/purchases`, { amount: '60.00', date, description: uniq('b'), categoryId: hh.expenseCat })));
  const bal = Number(one(`select a."openingBalance"+coalesce((select sum(p.amount) from postings p join transactions t on t.id=p."transactionId" where p."accountId"=a.id and t.status<>'CANCELLED'),0) from financial_accounts a where id='${id}'`));
  return { outcome: st(rs), violations: bal < 0 ? [`negative benefit balance ${bal}`] : [], statuses: rs };
};
S['one credit linked to two expenses beyond credit'] = async () => {
  const e1 = await hh.expense(A, '100.00'), e2 = await hh.expense(A, '100.00'), cr = await hh.income(A, '60.00');
  const rs = await race([() => link(cr, e1, '50.00'), () => link(cr, e2, '50.00')]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['two credits to one expense beyond expense'] = async () => {
  const e = await hh.expense(A, '60.00'), c1 = await hh.income(A, '50.00'), c2 = await hh.income(A, '50.00');
  const rs = await race([() => link(c1, e, '50.00'), () => link(c2, e, '50.00')]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['crossed multi-expense links (deadlock probe)'] = async () => {
  const es = [await hh.expense(A, '100.00'), await hh.expense(A, '100.00'), await hh.expense(A, '100.00')];
  const crs = [await hh.income(A, '90.00'), await hh.income(A, '90.00'), await hh.income(A, '90.00')];
  const rs = await race(crs.map((cr, i) => () => c.post('/refunds/links', { creditTransactionId: cr, allocations: (i % 2 ? [...es].reverse() : es).map((e) => ({ expenseTransactionId: e, amount: '30.00' })) })), 3);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['refund link vs cancel expense / credit'] = async () => {
  const e = await hh.expense(A, '60.00'), cr = await hh.income(A, '50.00');
  const victim = rand() < 0.5 ? e : cr;
  const rs = await race([() => link(cr, e, '20.00'), () => c.del(`/transactions/${victim}`, { reason: 'sintetico' })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['unlink twice + cancel credit'] = async () => {
  const e = await hh.expense(A, '60.00'), cr = await hh.income(A, '50.00'); const l = must(await link(cr, e, '20.00'), 'l').linkIds[0];
  const rs = await race([() => c.post(`/refunds/links/${l}/unlink`, { reason: 'a' }), () => c.post(`/refunds/links/${l}/unlink`, { reason: 'b' }), () => c.del(`/transactions/${cr}`, { reason: 'sintetico' })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['one debit allocated to 3 bills beyond debit'] = async () => {
  const tx = await hh.expense(A, '100.00'); const bills = [await bill('60.00'), await bill('60.00'), await bill('60.00')];
  const rs = await race(bills.map((b) => () => c.post(`/bills/${b}/payments`, { transactionId: tx, amount: '60.00' })));
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['two debits to one bill + unlink + cancel'] = async () => {
  const b = await bill('100.00'); const t1 = await hh.expense(A, '60.00'), t2 = await hh.expense(A, '60.00'); must(await c.post(`/bills/${b}/payments`, { transactionId: t1 }), 'p');
  const rs = await race([() => c.post(`/bills/${b}/payments`, { transactionId: t2 }), () => c.del(`/bills/${b}/payments/${t1}`), () => c.del(`/transactions/${t1}`, { reason: 'sintetico' })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
const billWithReturn = async () => { const b = await bill('50.00'); const tx = await hh.expense(A, '50.00'); must(await c.post(`/bills/${b}/payments`, { transactionId: tx }), 'pay'); const cr = await hh.income(A, '20.00'); const l = must(await link(cr, tx, '20.00'), 'link').linkIds[0]; return { b, tx, cr, l }; };
S['bill adjustments beyond pending (3 parallel)'] = async () => {
  const { b } = await billWithReturn(); const rs = await race([0, 1, 2].map((i) => () => c.post(`/bills/${b}/adjustments`, { kind: i % 2 ? 'REOPENED' : 'REDUCTION', amount: '15.00' })));
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['bill adjustment vs unlink refund'] = async () => {
  const { b, l } = await billWithReturn(); const rs = await race([() => c.post(`/bills/${b}/adjustments`, { kind: 'REDUCTION', amount: '20.00' }), () => c.post(`/refunds/links/${l}/unlink`, { reason: 'x' })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['bill adjustment vs cancel credit'] = async () => {
  const { b, cr } = await billWithReturn(); const rs = await race([() => c.post(`/bills/${b}/adjustments`, { kind: 'REOPENED', amount: '20.00' }), () => c.del(`/transactions/${cr}`, { reason: 'sintetico' })]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['bill adjustment vs unlink payment'] = async () => {
  const { b, tx } = await billWithReturn(); const rs = await race([() => c.post(`/bills/${b}/adjustments`, { kind: 'REOPENED', amount: '20.00' }), () => c.del(`/bills/${b}/payments/${tx}`)]);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['revoke adjustment twice'] = async () => {
  const { b } = await billWithReturn(); const id = must(await c.post(`/bills/${b}/adjustments`, { kind: 'REDUCTION', amount: '5.00' }), 'a').id;
  const rs = await race([0, 1].map(() => () => c.post(`/bills/${b}/adjustments/${id}/revoke`, { reason: 'x' })));
  const n = Number(one(`select count(*) from audit_events where action='bill.adjustment_revoked' and "entityId"='${b}'`));
  return { outcome: st(rs), violations: n !== 1 ? [`revoke audit count ${n}`] : [], statuses: rs };
};
S['two shared-debit bills: adjustments + relink (deadlock probe)'] = async () => {
  const tx = await hh.expense(A, '100.00'); const b1 = await bill('50.00'), b2 = await bill('50.00');
  must(await c.post(`/bills/${b1}/payments`, { transactionId: tx, amount: '50.00' }), '1'); must(await c.post(`/bills/${b2}/payments`, { transactionId: tx, amount: '50.00' }), '2');
  const cr = await hh.income(A, '80.00'); const l = must(await link(cr, tx, '60.00'), 'l').linkIds[0];
  const rs = await race([() => c.post(`/bills/${b1}/adjustments`, { kind: 'REDUCTION', amount: '10.00' }), () => c.post(`/bills/${b2}/adjustments`, { kind: 'REDUCTION', amount: '10.00' }), () => c.post(`/refunds/links/${l}/unlink`, { reason: 'x' }), () => c.post(`/bills/${b1}/audit`, {}), () => c.del(`/bills/${b2}/payments/${tx}`)], 4);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['50 mixed concurrent movements'] = async () => {
  const card = await hh.card();
  const rs = await race(Array.from({ length: 50 }, (_, i) => () => {
    const k = i % 5, base = { amount: `${1 + Math.floor(rand() * 20)}.${String(Math.floor(rand() * 100)).padStart(2, '0')}`, currency: 'EUR', date, description: uniq('m') };
    if (k === 0) return c.post('/transactions/expense', { ...base, accountId: A, categoryId: hh.expenseCat });
    if (k === 1) return c.post('/transactions/income', { ...base, accountId: B, categoryId: hh.incomeCat });
    if (k === 2) return c.post('/transactions/transfer', { ...base, fromAccountId: i % 2 ? A : B, toAccountId: i % 2 ? B : A });
    if (k === 3) return c.post('/transactions/expense', { ...base, cardId: card.id, categoryId: hh.expenseCat });
    return c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: A, amount: base.amount, date });
  }), 40);
  return { outcome: JSON.stringify(rs.reduce((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {})), violations: [], statuses: rs };
};
const archiveRace = (label, setup) => { S[label] = async () => {
  const s = await setup();
  const rs = await race([...s.ops, () => c.post(s.archivePath, {})], 25);
  const late = movementsAfterArchive(undefined, s.accountId);
  return { outcome: st(rs), violations: late.length ? [`${late.length} movement(s) committed after archive`] : [], statuses: rs };
}; };
archiveRace('archive account vs expense/income/transfer', async () => { const a = await hh.account(); return { accountId: a, archivePath: `/accounts/${a}/archive`, ops: [0, 1, 2, 3, 4, 5].map((i) => () => i % 3 === 0 ? c.post('/transactions/expense', { accountId: a, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date, description: uniq('a') }) : i % 3 === 1 ? c.post('/transactions/income', { accountId: a, categoryId: hh.incomeCat, amount: '1.00', currency: 'EUR', date, description: uniq('a') }) : c.post('/transactions/transfer', { fromAccountId: A, toAccountId: a, amount: '1.00', currency: 'EUR', date, description: uniq('a') })) }; });
archiveRace('archive card vs card purchase/installment', async () => { const card = await hh.card(); return { accountId: card.accountId, archivePath: `/cards/${card.id}/archive`, ops: [0, 1, 2, 3].map((i) => () => i % 2 ? c.post('/transactions/installment-purchase', { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '12.00', installmentCount: 6, currency: 'EUR', purchaseDate: date, description: uniq('a') }) : c.post('/transactions/expense', { cardId: card.id, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date, description: uniq('a') })) }; });
S['account opening balance edit vs first movement'] = async () => {
  const a = await hh.account(uniq('ob'), 'EUR', '100');
  const rs = await race([() => c.patch(`/accounts/${a}`, { openingBalance: '999' }), () => c.post('/transactions/expense', { accountId: a, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date, description: uniq('a') })], 8);
  const late = sql(`select 1 from audit_events a, transactions t join postings p on p."transactionId"=t.id where p."accountId"='${a}' and a."entityId"='${a}' and a.action='account.updated' and pg_xact_commit_timestamp(a.xmin) > pg_xact_commit_timestamp(t.xmin)`);
  return { outcome: st(rs), violations: late.length ? ['opening balance changed AFTER a committed movement'] : [], statuses: rs };
};
S['account archive vs reactivate vs archive'] = async () => {
  const a = await hh.account(); const rs = await race([0, 1, 2, 3].map(() => () => c.post(`/accounts/${a}/archive`, {})));
  return { outcome: st(rs), violations: rs.filter(ok).length !== 1 ? ['archive successes != 1'] : [], statuses: rs };
};
S['recategorize same movement (2 targets)'] = async () => {
  const e = await hh.expense(A, '10.00');
  const rs = await race([() => c.patch(`/transactions/${e}/category`, { categoryId: hh.expenseCats[1] }), () => c.patch(`/transactions/${e}/category`, { categoryId: hh.expenseCats[2] })], 4);
  const reasons = sql(`select reason from audit_events where "entityId"='${e}' and action='transaction.recategorized' order by pg_xact_commit_timestamp(xmin)`).map((r) => r[0]);
  const v = [];
  if (reasons.length === 2) { const from2 = reasons[1].replace('Categoria: ', '').split(' → ')[0]; const to1 = reasons[0].split(' → ')[1]; if (from2 !== to1) v.push(`audit chain broken: [${reasons.join('] [')}]`); }
  return { outcome: st(rs), violations: v, statuses: rs };
};
S['recategorize vs cancel'] = async () => {
  const e = await hh.expense(A, '10.00');
  const rs = await race([() => c.patch(`/transactions/${e}/category`, { categoryId: hh.expenseCats[1] }), () => c.del(`/transactions/${e}`, { reason: 'sintetico' })], 6);
  const late = sql(`select 1 from audit_events a, audit_events b where a."entityId"='${e}' and b."entityId"='${e}' and a.action='transaction.recategorized' and b.action='transaction.cancelled' and pg_xact_commit_timestamp(a.xmin) > pg_xact_commit_timestamp(b.xmin)`);
  return { outcome: st(rs), violations: late.length ? ['cancelled movement recategorized afterwards'] : [], statuses: rs };
};
S['contract price: 4 concurrent changes'] = async () => {
  const p = must(await c.post('/providers', { name: uniq('p') }), 'p').id; const ct = must(await c.post('/contracts', { providerId: p, name: uniq('ct'), currency: 'EUR', startDate: '2026-01-01', contractedAmount: '30.00' }), 'ct').id;
  const rs = await race(['31.00', '32.00', '33.00', '34.00'].map((a) => () => c.patch(`/contracts/${ct}`, { contractedAmount: a })), 6);
  const cur = one(`select "contractedAmount" from contracts where id='${ct}'`);
  const live = sql(`select "contractedAmount" from contract_price_versions where "contractId"='${ct}' and "supersededAt" is null order by "effectiveFrom" desc limit 1`)[0]?.[0];
  const v = []; if (cur !== live) v.push(`contract ${cur} != live version ${live}`);
  const chain = sql(`select reason from audit_events where "entityId"='${ct}' and action='contract.updated' order by pg_xact_commit_timestamp(xmin)`).map((r) => /contractedAmount: ([\d.]+) → ([\d.]+)/.exec(r[0] ?? '')).filter(Boolean);
  for (let i = 1; i < chain.length; i++) if (Number(chain[i][1]) !== Number(chain[i - 1][2])) { v.push(`audit chain broken: ${chain.map((m) => m[1] + '>' + m[2]).join(' , ')}`); break; }
  return { outcome: st(rs), violations: v, statuses: rs };
};
S['contract partial updates: amount lowered + discount raised'] = async () => {
  const p = must(await c.post('/providers', { name: uniq('p') }), 'p').id; const ct = must(await c.post('/contracts', { providerId: p, name: uniq('ct'), currency: 'EUR', startDate: '2026-01-01', contractedAmount: '100.00' }), 'ct').id;
  const rs = await race([() => c.patch(`/contracts/${ct}`, { contractedAmount: '10.00' }), () => c.patch(`/contracts/${ct}`, { discountAmount: '50.00' })], 4);
  const bad = sql(`select "contractedAmount","discountAmount" from contracts where id='${ct}' and "discountAmount">"contractedAmount"`);
  return { outcome: st(rs), violations: bad.length ? [`invalid terms stored: amount ${bad[0][0]} discount ${bad[0][1]}`] : [], statuses: rs };
};
S['contract partial updates: startDate vs endDate'] = async () => {
  const p = must(await c.post('/providers', { name: uniq('p') }), 'p').id; const ct = must(await c.post('/contracts', { providerId: p, name: uniq('ct'), currency: 'EUR', startDate: '2026-01-01', endDate: '2026-12-31' }), 'ct').id;
  const rs = await race([() => c.patch(`/contracts/${ct}`, { startDate: '2026-10-01' }), () => c.patch(`/contracts/${ct}`, { endDate: '2026-03-01' })], 4);
  const bad = sql(`select "startDate","endDate" from contracts where id='${ct}' and "endDate"<"startDate"`);
  return { outcome: st(rs), violations: bad.length ? [`end ${bad[0][1]} before start ${bad[0][0]}`] : [], statuses: rs };
};
S['contract currency change vs bill creation'] = async () => {
  const p = must(await c.post('/providers', { name: uniq('p') }), 'p').id; const ct = must(await c.post('/contracts', { providerId: p, name: uniq('ct'), currency: 'EUR', startDate: '2026-01-01' }), 'ct').id;
  const rs = await race([() => c.patch(`/contracts/${ct}`, { currency: 'BRL' }), () => c.post('/bills', { providerId: p, contractId: ct, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '5.00', currency: 'EUR' })], 8);
  const bad = sql(`select 1 from bills b join contracts k on k.id=b."contractId" where k.id='${ct}' and k.currency<>b.currency`);
  return { outcome: st(rs), violations: bad.length ? ['bill currency differs from contract'] : [], statuses: rs };
};
const newRule = async (extra = {}) => must(await c.post('/recurring', { name: uniq('rec'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-05', dayOfMonth: 5, expectedAmount: '10.00', ...extra }), 'r').id;
const dupPeriod = (id) => sql(`select to_char("dueDate",'YYYY-MM'), count(*), string_agg("dueDate"::text||':'||status::text, ' ') from expected_charges where "ruleId"='${id}' group by 1 having count(*)>1`);
S['recurring generate (8 parallel)'] = async () => {
  const id = await newRule(); sql(`delete from expected_charges where "ruleId"='${id}'`);
  const rs = await race(Array.from({ length: 8 }, () => () => c.post(`/recurring/${id}/generate`, {})), 5);
  return { outcome: st(rs), violations: dupPeriod(id).length ? ['duplicate period'] : [], statuses: rs };
};
S['recurring dayOfMonth change vs generate'] = async () => {
  const id = await newRule();
  const rs = await race([() => c.patch(`/recurring/${id}`, { dayOfMonth: 25 }), ...Array.from({ length: 6 }, () => () => c.post(`/recurring/${id}/generate`, {}))], 25);
  const d = dupPeriod(id);
  return { outcome: st(rs), violations: d.length ? [`two charges in one month: ${d[0][2]}`] : [], statuses: rs };
};
S['recurring pause vs generate'] = async () => {
  const id = await newRule(); sql(`delete from expected_charges where "ruleId"='${id}'`);
  const rs = await race([() => c.patch(`/recurring/${id}`, { isActive: false }), ...Array.from({ length: 6 }, () => () => c.post(`/recurring/${id}/generate`, {}))], 25);
  const n = Number(one(`select count(*) from expected_charges e join recurring_rules r on r.id=e."ruleId" where r.id='${id}' and not r."isActive" and e.status='EXPECTED'`));
  return { outcome: st(rs), violations: n ? [`paused rule keeps ${n} EXPECTED charges`] : [], statuses: rs };
};
const overdueRule = async (extra = {}) => { const id = await newRule({ startDate: future(40), dayOfMonth: undefined, toleranceDays: 0, ...extra }); const ch = one(`insert into expected_charges(id,"ruleId","dueDate","expectedAmount",currency,status,"updatedAt") values (gen_random_uuid(),'${id}','2026-10-01',10,'EUR','EXPECTED',now()) returning id`); return { id, ch }; };
S['run-checks twice (duplicate alerts)'] = async () => {
  const { ch } = await overdueRule();
  const rs = await race([0, 1].map(() => () => c.post('/inbox/run-checks', {})), 3);
  const n = Number(one(`select count(*) from review_items where "subjectId"='${ch}'`));
  return { outcome: st(rs), violations: n !== 1 ? [`${n} inbox items for one missing charge`] : [], statuses: rs };
};
const sweepVs = (label, act, expected) => { S[label] = async () => {
  // Several overdue charges: run-checks walks them one by one while the person acts on the last ones.
  const rules = []; for (let i = 0; i < 25; i++) rules.push(await overdueRule());
  const order = sql(`select e.id from expected_charges e join recurring_rules r on r.id=e."ruleId" where e.id in (${rules.map((r) => `'${r.ch}'`).join(',')})`).map((r) => r[0]);
  const victim = order[order.length - 1]; const tx = await hh.expense(A, '10.00');
  const p = c.post('/inbox/run-checks', {});
  await sleep(5 + Math.floor(rand() * 40));
  const a = await act(victim, tx); const r = await p;
  const [status, linked, open] = sql(`select e.status, (select count(*) from transactions t where t."expectedChargeId"=e.id), (select count(*) from review_items i where i."subjectId"=e.id and i.status='OPEN') from expected_charges e where e.id='${victim}'`)[0];
  const v = [];
  if (ok(a) && status !== expected) v.push(`action returned ${a.status} but charge ended ${status} (linked movements ${linked}, open alerts ${open})`);
  else if (ok(a) && Number(open) > 0) v.push(`charge ${status} but ${open} open "missing" alert(s)`);
  return { outcome: `${r.status}/${a.status}:${status}`, violations: v, statuses: [r, a] };
}; };
sweepVs('run-checks vs pay (match charge)', (ch, tx) => c.post(`/recurring/charges/${ch}/match`, { transactionId: tx }), 'MATCHED');
sweepVs('run-checks vs dismiss charge', (ch) => c.post(`/recurring/charges/${ch}/dismiss`, { reason: 'nao vem' }), 'DISMISSED');
S['dismiss vs match'] = async () => {
  const { ch } = await overdueRule(); const tx = await hh.expense(A, '10.00');
  const rs = await race([() => c.post(`/recurring/charges/${ch}/match`, { transactionId: tx }), () => c.post(`/recurring/charges/${ch}/dismiss`, { reason: 'nao vem' })], 6);
  return { outcome: st(rs), violations: rs.filter(ok).length !== 1 ? ['successes != 1'] : [], statuses: rs };
};
S['one movement matched to two charges'] = async () => {
  const a = await overdueRule(), b = await overdueRule(); const tx = await hh.expense(A, '10.00');
  const rs = await race([() => c.post(`/recurring/charges/${a.ch}/match`, { transactionId: tx }), () => c.post(`/recurring/charges/${b.ch}/match`, { transactionId: tx })], 4);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['match charge vs cancel movement'] = async () => {
  const { ch } = await overdueRule(); const tx = await hh.expense(A, '10.00');
  const rs = await race([() => c.post(`/recurring/charges/${ch}/match`, { transactionId: tx }), () => c.del(`/transactions/${tx}`, { reason: 'sintetico' })], 8);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['overlapping pairs (same debit, two credits)'] = async () => {
  const C = await hh.account(); const d = await hh.expense(A, '21.00'), i1 = await hh.income(B, '21.00'), i2 = await hh.income(C, '21.00');
  const rs = await race([() => c.post('/transfers/pair', { debitTransactionId: d, creditTransactionId: i1 }), () => c.post('/transfers/pair', { debitTransactionId: d, creditTransactionId: i2 })], 8);
  return { outcome: st(rs), violations: rs.filter(ok).length > 1 ? ['paired twice'] : [], statuses: rs };
};
S['pair vs cancel / refund link'] = async () => {
  const d = await hh.expense(A, '21.00'), i = await hh.income(B, '21.00');
  const other = rand() < 0.5 ? () => c.del(`/transactions/${d}`, { reason: 'sintetico' }) : async () => { const e = await hh.expense(A, '30.00'); return link(i, e, '5.00'); };
  const rs = await race([() => c.post('/transfers/pair', { debitTransactionId: d, creditTransactionId: i }), other], 8);
  return { outcome: st(rs), violations: [], statuses: rs };
};
S['pair vs recategorize'] = async () => {
  const d = await hh.expense(A, '21.00'), i = await hh.income(B, '21.00');
  const rs = await race([() => c.post('/transfers/pair', { debitTransactionId: d, creditTransactionId: i }), () => c.patch(`/transactions/${d}/category`, { categoryId: hh.expenseCats[1] })], 8);
  return { outcome: st(rs), violations: [], statuses: rs };
};
let month = 0;
S['budget concurrent set/remove'] = async () => {
  const m = `${2050 + Math.floor(month / 12)}-${String(1 + (month++ % 12)).padStart(2, '0')}-01`;
  must(await c.put('/budgets/limits', { month: m, categoryId: hh.expenseCat, currency: 'EUR', plannedAmount: '10.00' }), 'b');
  const rs = await race([() => c.put('/budgets/limits', { month: m, categoryId: hh.expenseCat, currency: 'EUR', plannedAmount: '20.00' }), () => c.put('/budgets/limits', { month: m, categoryId: hh.expenseCat, currency: 'EUR', plannedAmount: '30.00' }), () => c.del(`/budgets/limits?month=${m}&categoryId=${hh.expenseCat}&currency=EUR`)], 6);
  const lines = sql(`select l."plannedAmount" from budget_lines l join budgets b on b.id=l."budgetId" where b."householdId"='${H}' and b."periodStart"='${m}'`);
  const ev = sql(`select a.reason from audit_events a join budgets b on b.id=a."entityId" where b."householdId"='${H}' and b."periodStart"='${m}' order by pg_xact_commit_timestamp(a.xmin)`).map((r) => /previous=(\S+) (?:new=(\S+))?/.exec(r[0]));
  const v = []; let state = 'none';
  for (const [i, a] of sql(`select a.action, a.reason from audit_events a join budgets b on b.id=a."entityId" where b."householdId"='${H}' and b."periodStart"='${m}' order by pg_xact_commit_timestamp(a.xmin)`).entries()) { const prev = /previous=(\S+)/.exec(a[1])[1]; if (prev !== state) v.push(`audit chain at ${i}: previous=${prev} state=${state}`); state = a[0] === 'budget.limit.removed' ? 'none' : /new=(\S+)/.exec(a[1])[1]; }
  const final = lines[0]?.[0] ?? 'none';
  if (state === 'none' ? final !== 'none' : Number(final) !== Number(state)) v.push(`final ${final} != audit ${state}`);
  void ev; return { outcome: st(rs), violations: v, statuses: rs };
};
S['provider rename to same name'] = async () => {
  const p1 = must(await c.post('/providers', { name: uniq('p') }), 'p').id, p2 = must(await c.post('/providers', { name: uniq('p') }), 'p').id; const n = uniq('Same');
  const rs = await race([() => c.patch(`/providers/${p1}`, { name: n.toLowerCase() }), () => c.patch(`/providers/${p2}`, { name: n.toUpperCase() })], 4);
  return { outcome: st(rs), violations: rs.filter(ok).length > 1 ? ['two providers with same name (case-insensitive)'] : [], statuses: rs };
};

await fresh();
const selected = Object.entries(S).filter(([k]) => !process.env.ONLY || process.env.ONLY.split(',').some((o) => k.includes(o)));
const summary = [];
for (const [name, fn] of selected) {
  await fresh(); // own household per scenario, so one corrupted state cannot taint the next
  const rec = { name, rounds: 0, violatingRounds: 0, outcomes: {}, violations: {}, server5xx: {}, errors: [] };
  const seen = new Set();
  for (let round = 0; round < ROUNDS; round++) {
    try {
      const r = await fn(round);
      rec.rounds++;
      rec.outcomes[r.outcome] = (rec.outcomes[r.outcome] ?? 0) + 1;
      for (const s of r.statuses) if (s.status >= 500 || s.status === 0) { const k = `${s.status} ${s.json?.detail ?? s.text.slice(0, 80)}`; rec.server5xx[k] = (rec.server5xx[k] ?? 0) + 1; }
      const inv = invariants(undefined, H).filter((x) => !seen.has(x)); // only what this round introduced
      inv.forEach((x) => seen.add(x));
      const all = [...r.violations, ...inv];
      if (all.length) { rec.violatingRounds++; for (const x of all) { const k = x.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>'); if (Object.keys(rec.violations).length < 6 || k in rec.violations) rec.violations[k] = (rec.violations[k] ?? 0) + 1; } }
    } catch (e) { rec.errors.push(e.message.slice(0, 200)); if (rec.errors.length > 3) break; }
  }
  summary.push(rec);
  console.log(JSON.stringify(rec));
}
