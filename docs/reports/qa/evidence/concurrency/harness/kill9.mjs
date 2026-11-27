// kill -9 of the API at seeded random instants during multi-step writes, then restart, check atomicity, retry like a client.
// usage: node kill9.mjs [rounds] [seed]   (API on 3344, database "kill"); ONLY=name[,name]
import { setTimeout as delay } from 'node:timers/promises';
import { household, client, must, sql, one, uniq, rng, ok } from './lib.mjs';
import { invariants } from './invariants.mjs';
import { startApi } from './apiproc.mjs';
const ROUNDS = Number(process.argv[2] ?? 30), SEED = Number(process.argv[3] ?? 424242), DB = 'kill';
const rand = rng(SEED);
let api = await startApi({ port: 3344, db: DB });
const date = '2026-11-20';
let hh, c, A, B, H;
async function fresh() { hh = await household(api.base); c = hh.c; H = one(`select m."householdId" from household_memberships m join users u on u.id=m."userId" where u.email='${hh.email}'`, DB); A = await hh.account('A'); B = await hh.account('B'); }
const q = (s) => Number(one(s, DB));
async function quiesce() { for (let i = 0; i < 100; i++) { if (q(`select count(*) from pg_stat_activity where datname='${DB}' and pid<>pg_backend_pid() and (state='active' or state like 'idle in transaction%')`) === 0) return; await delay(100); } throw new Error('database did not quiesce'); }

// Each op: setup() -> { method, path, body, units(): number of business units applied (0..full), full, retryMayRefuse }
const OPS = {
  'installment purchase 120x': async () => {
    const card = await hh.card(); const desc = uniq('kinst');
    return { method: 'post', path: '/transactions/installment-purchase', body: { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '1200.07', installmentCount: 120, currency: 'EUR', purchaseDate: date, description: desc, merchantName: uniq('M') },
      full: 120, units: () => q(`select count(*) from transactions where "householdId"='${H}' and description like '${desc} (%'`) };
  },
  'import confirm 150 lines': async () => {
    const acc = await hh.account(uniq('imp')); const tag = uniq('kimp');
    const content = 'date,description,amount\n' + Array.from({ length: 150 }, (_, i) => `2026-11-${String(1 + (i % 20)).padStart(2, '0')},${tag} ${i},-${1 + (i % 9)}.${String(i % 100).padStart(2, '0')}`).join('\n') + '\n';
    const p = must(await c.post('/imports', { accountId: acc, filename: 'k.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }), 'preview');
    const ids = sql(`select id from imported_records where "batchId"='${p.batchId}' order by "lineNumber"`, DB).map((r) => r[0]);
    return { method: 'post', path: `/imports/${p.batchId}/confirm`, body: { selections: ids.map((id) => ({ recordId: id, categoryId: hh.expenseCat })) }, full: 150, partialAllowed: true,
      units: () => q(`select count(*) from transactions t join postings po on po."transactionId"=t.id where po."accountId"='${acc}'`),
      extra: () => { const [[status, flagged, txs, counter, audits, claimedNoTx]] = sql(`select b.status,(select count(*) from imported_records r where r."batchId"=b.id and r."isImported"),(select count(*) from transactions t join imported_records r on r.id=t."importedRecordId" where r."batchId"=b.id),b."importedRecords",(select count(*) from audit_events a where a."entityId"=b.id and a.action='import.confirmed'),(select count(*) from imported_records r where r."batchId"=b.id and r."isImported" and not exists(select 1 from transactions t where t."importedRecordId"=r.id)) from import_batches b where b.id='${p.batchId}'`, DB); return { status, flagged, txs, counter, audits, claimedNoTx }; } };
  },
  'transfer pairing': async () => {
    const e = await hh.expense(A, '21.00', date), i = await hh.income(B, '21.00', date);
    return { method: 'post', path: '/transfers/pair', body: { debitTransactionId: e, creditTransactionId: i }, full: 3,
      units: () => q(`select (select count(*) from transactions where id in ('${e}','${i}') and status='CANCELLED') + (select count(*) from transactions where "householdId"='${H}' and notes like '%(${e} / ${i})%' and status<>'CANCELLED')`) };
  },
  'card payment by pairing': async () => {
    const card = await hh.card(); await hh.cardExpense(card.id, '50.00', date);
    const e = await hh.expense(A, '21.00', date), i = await hh.income(card.accountId, '21.00', date);
    const st = one(`select s.id from card_statements s where "cardId"='${card.id}' order by "closingDate" limit 1`, DB);
    return { method: 'post', path: '/transfers/pair', body: { debitTransactionId: e, creditTransactionId: i, statementId: st }, full: 3,
      units: () => q(`select (select count(*) from transactions where id in ('${e}','${i}') and status='CANCELLED') + (select count(*) from transactions where "householdId"='${H}' and notes like '%(${e} / ${i})%' and status<>'CANCELLED')`) };
  },
  'refund distribution over 40 expenses': async () => {
    const es = []; for (let k = 0; k < 40; k++) es.push(await hh.expense(A, '10.00', date));
    const cr = await hh.income(A, '400.00', date);
    return { method: 'post', path: '/refunds/links', body: { creditTransactionId: cr, allocations: es.map((x) => ({ expenseTransactionId: x, amount: '10.00' })) }, full: 40,
      units: () => q(`select count(*) from transaction_refund_links where "creditTransactionId"='${cr}' and "unlinkedAt" is null`) };
  },
  'bill allocation': async () => {
    const p = must(await c.post('/providers', { name: uniq('p') }), 'p').id;
    const b = must(await c.post('/bills', { providerId: p, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-20', totalAmount: '50.00', currency: 'EUR' }), 'b').id;
    const t = await hh.expense(A, '50.00', date);
    return { method: 'post', path: `/bills/${b}/payments`, body: { transactionId: t }, full: 1, units: () => q(`select count(*) from bill_payments where "billId"='${b}'`),
      extra: () => ({ audits: String(q(`select count(*) from audit_events where "entityId"='${b}' and action='bill.payment_linked'`)) }) };
  },
  'card payment with idempotencyKey': async () => {
    const card = await hh.card(); await hh.cardExpense(card.id, '100.00', date);
    return { method: 'post', path: '/transactions/card-payment', body: { cardId: card.id, fromAccountId: A, amount: '40.00', date, idempotencyKey: uniq('kk-12345678') }, full: 1,
      units: () => q(`select count(*) from transactions t join postings po on po."transactionId"=t.id where po."accountId"='${card.accountId}' and t.kind='CARD_PAYMENT'`) };
  },
  'card payment without key (API default)': async () => {
    const card = await hh.card(); await hh.cardExpense(card.id, '100.00', date);
    return { method: 'post', path: '/transactions/card-payment', body: { cardId: card.id, fromAccountId: A, amount: '40.00', date }, full: 1,
      units: () => q(`select count(*) from transactions t join postings po on po."transactionId"=t.id where po."accountId"='${card.accountId}' and t.kind='CARD_PAYMENT'`) };
  },
  'card refund with link': async () => {
    const card = await hh.card(); const p = await hh.cardExpense(card.id, '100.00', date); const desc = uniq('kref');
    return { method: 'post', path: '/transactions/card-refund', body: { cardId: card.id, categoryId: hh.incomeCat, amount: '30.00', date, description: desc, purchaseTransactionId: p.id, idempotencyKey: uniq('kk-12345678') }, full: 2,
      units: () => q(`select (select count(*) from transactions where description='${desc}') + (select count(*) from transaction_refund_links where "expenseTransactionId"='${p.id}')`) };
  },
  'cancel transaction': async () => {
    const t = await hh.expense(A, '10.00', date);
    return { method: 'del', path: `/transactions/${t}`, body: { reason: 'sintetico' }, full: 1, units: () => q(`select count(*) from transactions where id='${t}' and status='CANCELLED'`) };
  },
  'recurring rule + 6 charges': async () => {
    const name = uniq('krec');
    return { method: 'post', path: '/recurring', body: { name, currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-05', expectedAmount: '10.00' }, full: 7, partialAllowed: true,
      units: () => q(`select count(*) + (select count(*) from expected_charges e join recurring_rules r2 on r2.id=e."ruleId" where r2.name='${name}') from recurring_rules r where r.name='${name}'`),
      extra: () => ({ audits: String(q(`select count(*) from audit_events a join recurring_rules r on r.id=a."entityId" where r.name='${name}'`)) }) };
  },
  'account create (no key)': async () => {
    const name = uniq('kacc');
    return { method: 'post', path: '/accounts', body: { name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' }, full: 1, units: () => q(`select count(*) from financial_accounts where name='${name}'`) };
  },
  'import preview (file + rows)': async () => {
    const acc = await hh.account(uniq('imp')); const tag = uniq('kprev');
    const content = 'date,description,amount\n' + Array.from({ length: 800 }, (_, i) => `2026-11-02,${tag} ${i},-1.00`).join('\n') + '\n';
    return { method: 'post', path: '/imports', body: { accountId: acc, filename: 'k.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } }, full: 800, partialAllowed: false,
      units: () => q(`select count(*) from imported_records r join import_batches b on b.id=r."batchId" where b."accountId"='${acc}'`),
      extra: () => ({ batches: sql(`select status from import_batches where "accountId"='${acc}'`, DB).map((r) => r[0]).join(',') }) };
  },
};

await fresh();
for (const [name, op] of Object.entries(OPS)) {
  if (process.env.ONLY && !process.env.ONLY.split(',').some((o) => name.includes(o))) continue;
  await fresh();
  // calibration: duration of an undisturbed run
  const cal = await op(); const t0 = performance.now(); must(await c[cal.method](cal.path, cal.body), `calibration ${name}`); const dur = performance.now() - t0;
  const rec = { name, seed: SEED, calibrationMs: Math.round(dur), rounds: 0, afterKill: { none: 0, full: 0, partial: 0 }, clientSawResponse: 0, partials: [], retryStatuses: {}, afterRetry: {}, violations: [], extraAfterKill: {}, extraAfterRetry: {}, errors: [] };
  for (let r = 0; r < ROUNDS; r++) {
    try {
      const s = await op();
      const wait = rand() * dur * 1.15;
      const inflight = c[s.method](s.path, s.body);
      await delay(wait); await api.kill('SIGKILL');
      const first = await inflight;
      await quiesce();
      api = await startApi({ port: 3344, db: DB });
      await delay(60); await quiesce(); // let the start-up top-up finish
      const u = s.units(); rec.rounds++;
      const kind = u === 0 ? 'none' : u === s.full ? 'full' : 'partial';
      rec.afterKill[kind]++; if (kind === 'partial') rec.partials.push(u);
      if (ok(first)) rec.clientSawResponse++;
      if (ok(first) && u !== s.full) rec.violations.push(`r${r}: client got ${first.status} but units=${u}/${s.full}`);
      if (s.extra && kind !== 'none') { const k = JSON.stringify(s.extra()); const key = name.startsWith('import confirm') ? JSON.stringify({ ...s.extra(), flagged: undefined, txs: undefined, counter: undefined }) : k; rec.extraAfterKill[key] = (rec.extraAfterKill[key] ?? 0) + 1; if (s.extra().claimedNoTx > 0) rec.violations.push(`r${r}: record flagged imported without transaction`); }
      let inv = invariants(DB, H); if (inv.length) rec.violations.push(`r${r} after kill: ${inv.join(' | ')}`);
      // client retry: the very same request
      const retry = await c[s.method](s.path, s.body);
      rec.retryStatuses[retry.status] = (rec.retryStatuses[retry.status] ?? 0) + 1;
      await quiesce();
      const u2 = s.units(); const label = `${kind} -> ${retry.status} units=${u2}/${s.full}`; const lab = label.replace(/^partial/, 'partial');
      rec.afterRetry[lab] = (rec.afterRetry[lab] ?? 0) + 1;
      if (s.extra) { const e = s.extra(); const key = JSON.stringify(name.startsWith('import confirm') ? { status: e.status, audits: e.audits, counterOk: e.counter === e.txs, claimedNoTx: e.claimedNoTx } : e); rec.extraAfterRetry[key] = (rec.extraAfterRetry[key] ?? 0) + 1; }
      inv = invariants(DB, H); if (inv.length) { rec.violations.push(`r${r} after retry: ${inv.join(' | ')}`); await fresh(); }
    } catch (e) { rec.errors.push(e.message.slice(0, 200)); if (!api.alive) api = await startApi({ port: 3344, db: DB }); if (rec.errors.length > 3) break; }
  }
  rec.violations = rec.violations.slice(0, 8);
  console.log(JSON.stringify(rec));
}
await api.kill();
