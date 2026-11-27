// Exact threshold of GET /benefit-cards/report: the requested month bounds how much history is loaded.
import * as C from './lib/common.mjs';
const DB = process.argv[2] ?? 'perf_50000';
const months = [];
for (let y = 2019; y <= 2026; y++) for (let m = 1; m <= 12; m++) if (!(y === 2026 && m > 11)) months.push(`${y}-${String(m).padStart(2, '0')}`);
const count = (month) => {
  const [r] = C.rows(DB, `select count(distinct t.id), count(*) from postings p join transactions t on t.id=p."transactionId" join financial_accounts a on a.id=p."accountId" where a.kind='ASSET' and a.status<>'CLOSED' and t.status<>'CANCELLED' and t.date < (date '${month}-01' + interval '1 month')`);
  return { transactions: +r[0], postings: +r[1] };
};
const srv = C.startApi(DB, { tag: `threshold-${DB}` });
const out = [];
try {
  await srv.ready;
  const api = C.client();
  await C.login(api);
  const call = async (month, n = 3) => {
    const ms = []; let r;
    for (let i = 0; i < n; i++) { r = await api.get(`/benefit-cards/report?month=${month}-15`); ms.push(r.ms); }
    const row = { month, status: r.status, p50ms: C.summary(ms).p50, ...count(month) };
    out.push(row);
    return row;
  };
  C.host('threshold benefit before', [srv.pid]);
  // latency growth below the limit
  for (const m of ['2020-12', '2022-12', '2023-12', '2024-12', '2025-06', '2025-12']) await call(m);
  let lo = 0, hi = months.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; const r = await call(months[mid], 1); if (r.status === 200) lo = mid + 1; else hi = mid; }
  await call(months[lo]); await call(months[lo - 1]);
  C.host('threshold benefit after', [srv.pid]);
} finally { await srv.stop(); }
out.sort((a, b) => a.month.localeCompare(b.month));
C.saveJson(`threshold-benefit-${DB}.json`, out);
console.table(out);
