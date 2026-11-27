// How much card history does it take for ONE 120-installment purchase, alone, to hit the 5 s limit?
// Repeats the purchase serially on one clone and records duration against history; stops at the first
// failures. Then measures ordinary card operations at that history. usage: node serial-limit.mjs <db>
import { performance } from 'node:perf_hooks';
import * as C from './lib/common.mjs';
import * as I from './lib/import.mjs';

const DB = process.argv[2] ?? 'perf_50000';
const MAX_MINUTES = Number(process.argv[3] ?? 25);
const W = `${DB}_s`;
const meta = C.loadJson(`meta-${DB}.json`);
const card = meta.cards[0];
const history = () => ({ cardTx: Number(C.one(W, `select count(distinct "transactionId") from postings where "accountId"='${card.accountId}'`)), statements: Number(C.one(W, `select count(*) from card_statements where "cardId"='${card.id}'`)), transactions: Number(C.one(W, 'select count(*) from transactions')), plans: Number(C.one(W, 'select count(*) from installment_plans')) });
I.cloneDb(DB, W);
const tag = `serial-limit-${DB}`;
const srv = C.startApi(W, { tag });
const out = { db: DB, curve: [], failures: [], after: [] };
try {
  await srv.ready;
  const api = C.client();
  await C.login(api);
  C.host(`${tag} before`, [srv.pid]);
  const started = performance.now();
  let consecutive = 0; let n = 0;
  const buy = (count) => api.post('/transactions/installment-purchase', { cardId: card.id, categoryId: meta.expCats[4], totalAmount: `${count * 10}.00`, installmentCount: count, currency: 'EUR', purchaseDate: meta.today, description: `limite série ${++n}` });
  let hist = history();
  while (consecutive < 3 && performance.now() - started < MAX_MINUTES * 60000) {
    const r = await buy(120);
    const point = { i: n, cardTxBefore: hist.cardTx, status: r.status, ms: Math.round(r.ms) };
    out.curve.push(point);
    if (r.status >= 300) {
      consecutive++;
      const now = history();
      out.failures.push({ ...point, detail: r.json?.detail, partial: now.cardTx !== hist.cardTx || now.plans !== hist.plans || now.transactions !== hist.transactions });
    } else consecutive = 0;
    if (n % 5 === 0 || r.status >= 300) { C.saveJson(`${tag}.json`, out); console.log(JSON.stringify(point)); C.host(`${tag} ${n}`, [srv.pid]); }
    hist = history();
  }
  out.atEnd = { ...history(), unbalanced: I.unbalanced(W) };
  const timed = async (name, fn, times = 5) => { const ms = []; const codes = []; for (let i = 0; i < times; i++) { const r = await fn(i); ms.push(r.ms); codes.push(r.status); } out.after.push({ name, ...C.summary(ms), codes: [...new Set(codes)] }); };
  await timed('installment.120', () => buy(120), 3);
  await timed('installment.60', () => buy(60), 3);
  await timed('installment.24', () => buy(24), 3);
  await timed('installment.12', () => buy(12), 5);
  await timed('expense.card', () => api.post('/transactions/expense', { cardId: card.id, categoryId: meta.expCats[4], amount: '1.00', currency: 'EUR', date: meta.today, description: `despesa limite ${++n}` }), 10);
  await timed('card.payment', (i) => api.post('/transactions/card-payment', { cardId: card.id, fromAccountId: meta.accounts.main.id, amount: '0.10', date: meta.today, allowExcess: true, idempotencyKey: `qalimit-${Date.now()}-${i}` }), 10);
  out.atFinal = { ...history(), unbalanced: I.unbalanced(W), p2028LogLines: I.p2028InLog(tag), dbSize: C.one(W, 'select pg_size_pretty(pg_database_size(current_database()))') };
  C.host(`${tag} after`, [srv.pid]);
  C.saveJson(`${tag}.json`, out);
  console.log(JSON.stringify({ iterations: out.curve.length, firstFailure: out.failures[0] ?? null, failures: out.failures.length, atEnd: out.atEnd, after: out.after, atFinal: out.atFinal }));
} finally {
  await srv.stop();
  I.dropDb(W);
}
