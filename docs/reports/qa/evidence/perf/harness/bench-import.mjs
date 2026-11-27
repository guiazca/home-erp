// Import preview + confirm, serially, each repetition on a fresh clone of the dataset.
// usage: node bench-import.mjs <db> <lines:reps,...> [target=main|cardA] [seed=910000]
import * as C from './lib/common.mjs';
import * as I from './lib/import.mjs';

const DB = process.argv[2];
const PLAN = process.argv[3].split(',').map((x) => x.split(':').map(Number));
const TARGET = process.argv[4] ?? 'main';
const SEED = Number(process.argv[5] ?? 910000);
const meta = C.loadJson(`meta-${DB}.json`);
const W = `${DB}_i`;
const accountId = TARGET === 'main' ? meta.accounts.main.id : meta.cards[0].accountId;
const file = `import-${DB}-${TARGET}.json`;
const results = C.loadJson(file)?.results ?? [];

for (const [lines, reps] of PLAN) {
  for (let rep = 1; rep <= reps; rep++) {
    I.cloneDb(DB, W);
    const tag = `import-${DB}-${TARGET}-${lines}-${rep}`;
    const srv = C.startApi(W, { tag });
    try {
      await srv.ready;
      const api = C.client();
      await C.login(api);
      const { content, sum } = I.csv(lines, SEED + lines + rep, meta.today);
      const before = C.host(`${tag} before`, [srv.pid]);
      const res0 = I.residue(W); const sum0 = I.accountSum(W, accountId);
      const rss0 = C.rssMb(srv.pid);
      C.statsReset(W);
      const preview = await I.longPost(api.cookie, '/imports', { accountId, filename: `qa-${lines}.csv`, content, mapping: I.MAPPING });
      const pStats = C.statsTotals(W);
      const rss1 = C.rssMb(srv.pid);
      const row = { lines, rep, target: TARGET, seed: SEED + lines + rep, preview: { status: preview.status, ms: Math.round(preview.ms), bytes: preview.bytes, queries: pStats.calls, dbMs: Math.round(pStats.execMs + pStats.planMs), detail: preview.status < 300 ? undefined : preview.json?.detail ?? preview.text.slice(0, 200) }, rssMb: [rss0, rss1] };
      if (preview.status >= 300) {
        const res1 = I.residue(W);
        row.preview.residueAfterFailure = Object.fromEntries(Object.keys(res1).map((k) => [k, res1[k] - res0[k]]));
        row.preview.p2028LogLines = I.p2028InLog(tag);
      } else {
        const selections = preview.json.records.map((r) => ({ recordId: r.id, categoryId: meta.expCats[4] }));
        const verdicts = {}; for (const r of preview.json.records) verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1;
        row.preview.verdicts = verdicts;
        C.statsReset(W);
        const confirm = await I.longPost(api.cookie, `/imports/${preview.json.batchId}/confirm`, { selections });
        const cStats = C.statsTotals(W);
        row.confirmTop = C.statsRead(W, 4).map((s) => ({ calls: s.calls, meanMs: s.mean_ms, totalMs: Math.round(s.exec_ms + s.plan_ms), query: s.query.slice(0, 500) }));
        const moved = I.accountSum(W, accountId) - sum0;
        row.confirm = { status: confirm.status, ms: Math.round(confirm.ms), requestBytes: confirm.requestBytes, imported: confirm.json?.imported, skipped: confirm.json?.skipped, errors: confirm.json?.errors?.length, queries: cStats.calls, dbMs: Math.round(cStats.execMs + cStats.planMs), msPerLine: Math.round((confirm.ms / lines) * 10) / 10, detail: confirm.status < 300 ? undefined : confirm.json?.detail ?? confirm.text.slice(0, 200) };
        row.ledger = { expectedMove: C.dec(-sum), actualMove: C.dec(moved), exact: moved === -sum, unbalanced: I.unbalanced(W), p2028LogLines: I.p2028InLog(tag) };
        row.rssMb.push(C.rssMb(srv.pid));
      }
      const after = C.host(`${tag} after`, [srv.pid]);
      row.foreignCpu = [before.foreignCpu, after.foreignCpu];
      results.push(row);
      C.saveJson(file, { db: DB, target: TARGET, results });
      console.log(JSON.stringify({ lines, rep, target: TARGET, preview: row.preview, confirm: row.confirm, ledger: row.ledger, noise: row.foreignCpu, rss: row.rssMb }));
    } finally {
      await srv.stop();
      I.dropDb(W);
    }
  }
}
