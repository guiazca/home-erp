// Read endpoints. usage: node bench-reads.mjs <db> [samples=50] [warmup=5] [only-regex]
// Serial requests, one client. Per endpoint: warm-up discarded, pg_stat_statements reset, samples, totals read.
import * as C from './lib/common.mjs';

const DB = process.argv[2];
const SAMPLES = Number(process.argv[3] ?? 50);
const WARMUP = Number(process.argv[4] ?? 5);
const ONLY = process.argv[5] ? new RegExp(process.argv[5]) : null;
const meta = C.loadJson(`meta-${DB}.json`);
const q = (sql) => C.one(DB, sql);

const cardA = meta.cards[0];
const total = Number(q("select count(*) from transactions where status <> 'CANCELLED'"));
const middleCursor = q(`select id from transactions where status <> 'CANCELLED' order by date desc, "createdAt" desc offset ${Math.floor(total / 2)} limit 1`);
const bigStatement = q(`select s.id from card_statements s join transactions t on t."cardStatementId" = s.id where s."cardId"='${cardA.id}' group by s.id order by count(*) desc, s.id limit 1`);
const creditId = q(`select id from transactions where kind='INCOME' and status<>'CANCELLED' and description like 'Reembolso %' limit 1`);
const expenseWithRefund = q(`select "expenseTransactionId" from transaction_refund_links where "unlinkedAt" is null limit 1`);
const lastExpense = q(`select id from transactions where kind='EXPENSE' and status<>'CANCELLED' and date <= '${meta.today}' order by date desc, "createdAt" desc limit 1`);
const apiBatch = q(`select id from import_batches where "fileId" is not null order by "createdAt" desc limit 1`);
const billId = meta.billIds.at(-1);
const topCategory = q(`select "categoryId" from postings p join categories c on c.id=p."categoryId" where c.type='EXPENSE' group by 1 order by count(*) desc, 1 limit 1`);

const endpoints = [
  // layout shell, requested by every page
  ['auth.me', '/auth/me'], ['inbox.counts', '/inbox/counts'], ['instance', '/instance'], ['maintenance', '/maintenance'],
  ['dashboard.summary', '/dashboard/summary'],
  ['tx.list.default100', '/transactions?limit=100'],
  ['tx.list.limit200', '/transactions?limit=200'],
  ['tx.search.common', '/transactions?search=Supermercado&limit=100'],
  ['tx.search.nomatch', '/transactions?search=zzz-sem-resultado&limit=100'],
  ['tx.filter.kind', '/transactions?kind=CARD_PAYMENT&limit=100'],
  ['tx.filter.account', `/transactions?accountId=${meta.accounts.main.id}&limit=100`],
  ['tx.filter.cardExpense', `/transactions?kind=EXPENSE&accountId=${cardA.accountId}&limit=100`],
  ['tx.filter.category', `/transactions?categoryId=${topCategory}&limit=100`],
  ['tx.filter.person', `/transactions?holderPersonId=${meta.people[0]}&limit=100`],
  ['tx.filter.month', '/transactions?from=2026-10-01&to=2026-10-31&limit=100'],
  ['tx.page.middleCursor', `/transactions?limit=100&cursor=${middleCursor}`],
  ['tx.refunds', `/transactions/${expenseWithRefund}/refunds`],
  ['tx.ruleProposal', `/transactions/${lastExpense}/rule-proposal`],
  ['refunds.candidates', `/refunds/candidates?creditId=${creditId}`],
  ['accounts.list', '/accounts'], ['accounts.totals', '/accounts/totals'],
  ['categories.flat', '/categories/flat'],
  ['cards.list', '/cards'],
  ['cards.statements', `/cards/${cardA.id}/statements`],
  ['cards.statementDetail', `/cards/statements/${bigStatement}`],
  ['cards.unassigned', `/cards/${cardA.id}/unassigned-movements`],
  ['report.monthly', '/reports/monthly?month=2026-11-15'],
  ['report.monthly.person', `/reports/monthly?month=2026-11-15&holderPersonId=${meta.people[0]}`],
  ['report.balances', '/reports/balances?month=2026-11-15'],
  ['report.annual', '/reports/annual?year=2026'],
  ['calendar.month', '/calendar?from=2026-11-01&to=2026-11-30'],
  ['calendar.upcoming400', '/calendar?from=2025-12-22&to=2027-01-26'],
  ['inbox.list', '/inbox'],
  ['recurring.list', '/recurring'],
  ['providers.list', '/providers'],
  ['bills.history', `/bills/history/${meta.providerIds[0]}`],
  ['bills.variance', `/bills/${billId}/variance`],
  ['bills.settlement', `/bills/${billId}/settlement`],
  ['bills.audit', `/bills/${billId}/audit`],
  ['budgets.status', '/budgets/status?month=2026-11-15'],
  ['contracts.list', '/contracts'],
  ['contracts.history', `/contracts/${meta.contractIds[0]}/history`],
  ['contracts.bills', `/contracts/${meta.contractIds[0]}/bills`],
  ['imports.list', '/imports'],
  ['imports.preview100', `/imports/${apiBatch}/preview`],
  ['transfers.candidates', '/transfers/candidates'],
  ['benefit.overview', '/benefit-cards'],
  ['benefit.report', '/benefit-cards/report?month=2026-11-15'],
  ['benefit.movements', `/benefit-cards/${meta.benefitId}/movements`],
  ['rates.list', '/exchange-rates'], ['rules.list', '/categorization/rules'], ['people.list', '/people'], ['profile', '/profile'], ['members', '/members'],
  ['export.csv.month', '/reports/export/transactions?month=2026-11-15'],
  ['export.csv.year', '/reports/export/transactions?from=2026-01-01&to=2026-12-31'],
  ['export.csv.5y.ledger', `/reports/export/transactions?from=2022-01-01&to=2026-12-31`],
  ['export.csv.5y.simple', `/reports/export/transactions?from=2022-01-01&to=2026-12-31&mode=simple`],
  ['export.json.5y', `/reports/export/transactions.json?from=2022-01-01&to=2026-12-31`],
  ['export.csv.annual', '/reports/export/annual?year=2026'],
].filter(([name]) => !ONLY || ONLY.test(name));

const srv = C.startApi(DB, { tag: `reads-${DB}` });
const out = [];
const NOISY = 220; // foreign CPU (% of one core, 8 cores) above which a batch is repeated
try {
  await srv.ready;
  const api = C.client();
  await C.login(api);
  C.host(`reads ${DB} start`, [srv.pid]);
  const rssStart = C.rssMb(srv.pid);
  for (const [name, path] of endpoints) {
    let attempt = 0; let entry;
    do {
      attempt++;
      const before = C.host(`reads ${DB} ${name} before`, [srv.pid]);
      let coldMs = null;
      for (let i = 0; i < WARMUP; i++) { const r = await api.get(path); if (i === 0) coldMs = Math.round(r.ms * 10) / 10; }
      C.statsReset(DB);
      const times = []; const errors = {}; let bytes = 0; let items = null; let n = SAMPLES;
      for (let i = 0; i < n; i++) {
        const r = await api.get(path);
        times.push(r.ms); bytes = r.bytes;
        if (r.status !== 200) errors[r.status] = (errors[r.status] ?? 0) + 1;
        else if (i === 0 && r.json) { const j = r.json; items = Array.isArray(j) ? j.length : j.items?.length ?? j.rows?.length ?? j.events?.length ?? j.records?.length ?? null; }
        if (i === 2 && n > 30 && times.reduce((a, b) => a + b, 0) / 3 > 700) n = 30;
      }
      const totals = C.statsTotals(DB);
      const top = C.statsRead(DB, 4).map((s) => ({ calls: s.calls / n, meanMs: s.mean_ms, maxMs: s.max_ms, rows: Number(s.rows) / n, blocks: Math.round((s.hit + s.read) / n), query: s.query.slice(0, 600) }));
      const after = C.host(`reads ${DB} ${name} after`, [srv.pid]);
      entry = { name, path: path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), ...C.summary(times), errors: Object.values(errors).reduce((a, b) => a + b, 0), errorCodes: errors, bytes, items, coldMs, queries: Math.round((totals.calls / n) * 10) / 10, dbMs: Math.round(((totals.execMs + totals.planMs) / n) * 10) / 10, dbPlanMs: Math.round((totals.planMs / n) * 10) / 10, dbRows: Math.round(totals.rows / n), foreignCpu: [before.foreignCpu, after.foreignCpu], attempt, rssMb: C.rssMb(srv.pid), top };
    } while ((entry.foreignCpu[0] > NOISY || entry.foreignCpu[1] > NOISY) && attempt < 3);
    out.push(entry);
    C.saveJson(`reads-${DB}${ONLY ? '-partial' : ''}.json`, { db: DB, samples: SAMPLES, warmup: WARMUP, rssStartMb: rssStart, rssEndMb: C.rssMb(srv.pid), results: out });
  }
  C.host(`reads ${DB} end`, [srv.pid]);
} finally {
  await srv.stop();
}
console.log('endpoint                 n   p50    p95    p99    max   err  bytes    items  q/req  dbMs  rss  noise attempts');
for (const r of out) console.log(`${r.name.padEnd(24)} ${String(r.n).padStart(2)} ${String(r.p50).padStart(6)} ${String(r.p95).padStart(6)} ${String(r.p99).padStart(6)} ${String(r.max).padStart(6)} ${String(r.errors).padStart(3)} ${String(r.bytes).padStart(9)} ${String(r.items ?? '-').padStart(6)} ${String(r.queries).padStart(6)} ${String(r.dbMs).padStart(6)} ${String(r.rssMb).padStart(5)} ${Math.max(...r.foreignCpu)} ${r.attempt}`);
