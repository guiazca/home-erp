// Write endpoints and login. usage: node bench-writes.mjs <db> [samples=30] [warmup=3]
// Runs on a throwaway clone (<db>_w) so the read datasets stay pristine. Targets of cancel/refund are
// created before the statistics reset, so the counters hold only the timed requests.
import * as C from './lib/common.mjs';

const DB = process.argv[2];
const N_SAMPLES = Number(process.argv[3] ?? 30);
const WARMUP = Number(process.argv[4] ?? 3);
const meta = C.loadJson(`meta-${DB}.json`);
const W = `${DB}_w`;
const clone = () => { C.psql('qa', `drop database if exists ${W} with (force)`); C.psql('qa', `create database ${W} template ${DB}`); };
const cardA = meta.cards[0];
const cat = meta.expCats[4];
const acc = meta.accounts;
const history = () => ({ cardATx: Number(C.one(W, `select count(distinct "transactionId") from postings where "accountId"='${cardA.accountId}'`)), cardAStatements: Number(C.one(W, `select count(*) from card_statements where "cardId"='${cardA.id}'`)), transactions: Number(C.one(W, 'select count(*) from transactions')) });
let uniq = 0;
const expense = (extra) => ({ categoryId: cat, amount: '3.21', currency: 'EUR', date: meta.today, description: `escrita QA ${++uniq}`, ...extra });
const out = [];

async function scenario(api, srv, name, { setup, request, check, samples = N_SAMPLES, warmup = WARMUP, freshClone = false }) {
  const targets = [];
  for (let i = 0; i < warmup + samples; i++) targets.push(setup ? await setup(i) : i);
  const before = C.host(`writes ${W} ${name} before`, [srv.pid]);
  for (let i = 0; i < warmup; i++) await request(targets[i], i);
  const hist0 = history();
  C.statsReset(W);
  const ok = []; const failed = []; const codes = {};
  for (let i = warmup; i < warmup + samples; i++) {
    const r = await request(targets[i], i);
    if (r.status >= 200 && r.status < 300) ok.push(r.ms);
    else { failed.push(r.ms); const k = `${r.status} ${(r.json?.detail ?? r.text ?? '').slice(0, 160)}`; codes[k] = (codes[k] ?? 0) + 1; }
  }
  const totals = C.statsTotals(W);
  const top = C.statsRead(W, 5).map((s) => ({ calls: s.calls / samples, meanMs: s.mean_ms, totalMs: Math.round(s.exec_ms + s.plan_ms), rows: Number(s.rows), query: s.query.slice(0, 400) }));
  const after = C.host(`writes ${W} ${name} after`, [srv.pid]);
  const entry = { name, ...C.summary(ok), attempts: samples, errors: failed.length, errorCodes: codes, failedMs: failed.length ? C.summary(failed) : undefined, queries: Math.round(totals.calls / samples), dbMs: Math.round(((totals.execMs + totals.planMs) / samples) * 10) / 10, historyBefore: hist0, historyAfter: history(), foreignCpu: [before.foreignCpu, after.foreignCpu], extra: check ? await check() : undefined, top };
  out.push(entry);
  C.saveJson(`writes-${DB}.json`, { db: DB, samples: N_SAMPLES, warmup: WARMUP, results: out });
  console.log(`${name.padEnd(26)} ok=${ok.length}/${samples} p50=${entry.p50} p95=${entry.p95} p99=${entry.p99} max=${entry.max} q/req=${entry.queries} dbMs=${entry.dbMs} cardA=${hist0.cardATx}->${entry.historyAfter.cardATx} noise=${Math.max(...entry.foreignCpu)} ${JSON.stringify(codes)} ${entry.extra ? JSON.stringify(entry.extra) : ''}`);
}

clone();
const srv = C.startApi(W, { tag: `writes-${DB}` });
try {
  await srv.ready;
  const api = C.client();
  await C.login(api);
  const created = async (path, body) => C.must(api.post(path, body), path);

  await scenario(api, srv, 'expense.account', { request: () => api.post('/transactions/expense', expense({ accountId: acc.main.id })) });
  await scenario(api, srv, 'expense.cardLongHistory', { request: () => api.post('/transactions/expense', expense({ cardId: cardA.id })) });
  await scenario(api, srv, 'transfer.withFee', { request: () => api.post('/transactions/transfer', { fromAccountId: acc.main.id, toAccountId: acc.save.id, amount: '25.00', currency: 'EUR', feeAmount: '0.80', feeCategoryId: meta.expCats[1], date: meta.today, description: `transferência QA ${++uniq}` }) });
  await scenario(api, srv, 'card.payment', {
    setup: async (i) => i,
    request: () => api.post('/transactions/card-payment', { cardId: cardA.id, fromAccountId: acc.main.id, amount: '0.10', date: meta.today, allowExcess: true, idempotencyKey: `qaperfpay-${Date.now()}-${++uniq}` }),
  });
  await scenario(api, srv, 'refund.link', {
    setup: async () => {
      const e = await created('/transactions/expense', expense({ accountId: acc.main.id, amount: '10.00' }));
      const c = await created('/transactions/income', { accountId: acc.main.id, categoryId: meta.incCats[0], amount: '4.00', currency: 'EUR', date: meta.today, description: `reembolso QA ${++uniq}` });
      return { e: e.id, c: c.id };
    },
    request: (t) => api.post('/refunds/links', { creditTransactionId: t.c, allocations: [{ expenseTransactionId: t.e, amount: '4.00' }] }),
  });
  await scenario(api, srv, 'cancel.accountExpense', { setup: async () => (await created('/transactions/expense', expense({ accountId: acc.main.id }))).id, request: (id) => api.del(`/transactions/${id}`, { reason: 'anulação QA' }) });
  await scenario(api, srv, 'cancel.cardExpense', { setup: async () => (await created('/transactions/expense', expense({ cardId: cardA.id }))).id, request: (id) => api.del(`/transactions/${id}`, { reason: 'anulação QA' }) });

  await scenario(api, srv, 'inbox.runChecks', { request: () => api.post('/inbox/run-checks', {}) });

  /* login: one account, one address; successful attempts */
  await scenario(api, srv, 'login', { samples: N_SAMPLES, warmup: WARMUP, request: () => C.client().post('/auth/login', { email: C.ADMIN, password: C.PASSWORD }) });

  /* installments last: they grow the card history; 12 first, then 120, each on a fresh clone */
  for (const count of [12, 120]) {
    await srv.stop();
    clone();
    const s2 = C.startApi(W, { tag: `writes-${DB}-inst${count}` });
    try {
      await s2.ready;
      const a2 = C.client();
      await C.login(a2);
      const plans = () => Number(C.one(W, `select count(*) from installment_plans where description like 'parcelada QA %'`));
      await scenario(a2, s2, `installment.${count}`, {
        warmup: 1,
        request: () => a2.post('/transactions/installment-purchase', { cardId: cardA.id, categoryId: cat, totalAmount: `${count * 10}.00`, installmentCount: count, currency: 'EUR', purchaseDate: meta.today, description: `parcelada QA ${++uniq}` }),
        check: () => ({
          plans: plans(),
          partialPlans: Number(C.one(W, `select count(*) from installment_plans p where description like 'parcelada QA %' and (select count(*) from installments i join transactions t on t."installmentId"=i.id where i."planId"=p.id) <> p."installmentCount"`)),
          unbalanced: Number(C.one(W, 'select count(*) from (select "transactionId", currency from postings group by 1,2 having sum(amount) <> 0) x')),
        }),
      });
    } finally { await s2.stop(); }
  }
} finally {
  await srv.stop();
  C.psql('qa', `drop database if exists ${W} with (force)`);
}
