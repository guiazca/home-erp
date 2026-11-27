// Captures the real statements (with parameters) of selected requests from our own server's log, then runs
// EXPLAIN (ANALYZE, BUFFERS) on the worst ones. usage: node explain.mjs <db>
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import * as C from './lib/common.mjs';
import * as I from './lib/import.mjs';

const DB = process.argv[2] ?? 'perf_50000';
const W = `${DB}_x`;
const meta = C.loadJson(`meta-${DB}.json`);
const card = meta.cards[0];
I.cloneDb(DB, W);
C.psql('qa', `alter database ${W} set log_min_duration_statement = 0`);
C.psql(W, 'vacuum analyze');
const srv = C.startApi(W, { tag: `explain-${DB}` });
const report = { db: DB, requests: [], plans: [] };
const logsSince = (since) => { const r = spawnSync('docker', ['logs', '--since', since, C.PG], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }); return `${r.stdout}${r.stderr}`; };
function parse(log) {
  const out = []; let cur = null;
  for (const line of log.split('\n')) {
    const m = line.match(/LOG:\s+duration: ([\d.]+) ms\s+execute [^:]+: (.*)$/);
    if (m) { cur = { ms: Number(m[1]), sql: m[2], params: [] }; out.push(cur); continue; }
    const d = line.match(/DETAIL:\s+(?:P|p)arameters: (.*)$/);
    if (d && cur) { cur.params = [...d[1].matchAll(/\$(\d+) = (NULL|'(?:[^']|'')*')/g)].map((x) => x[2]); continue; }
    if (/^\d{4}-\d\d-\d\d /.test(line)) { if (!/DETAIL/.test(line)) cur = null; } else if (cur && !cur.params.length) cur.sql += ` ${line.trim()}`;
  }
  return out;
}
try {
  await srv.ready;
  const api = C.client();
  await C.login(api);
  const middle = C.one(W, `select id from transactions where status <> 'CANCELLED' order by date desc, "createdAt" desc offset 24000 limit 1`);
  const second = (await C.must(api.get('/transactions?limit=100'), 'page 1')).nextCursor;
  const run = async (name, fn) => {
    const since = new Date(Date.now() - 200).toISOString();
    const r = await fn();
    const marker = `qa_marker_${name.replace(/\W/g, '_')}`;
    C.psql(W, `select 1 as ${marker}`);
    const stmts = parse(logsSince(since).split(marker)[0]);
    const worst = [...stmts].sort((a, b) => b.ms - a.ms).slice(0, 3);
    report.requests.push({ name, status: r.status, ms: Math.round(r.ms), statements: stmts.length, dbMsLogged: Math.round(stmts.reduce((a, s) => a + s.ms, 0)), worst: worst.map((s) => ({ ms: s.ms, params: s.params.length, endsWith: s.sql.slice(-140), hasLimit: /\bLIMIT\b/i.test(s.sql) })) });
    return stmts;
  };
  const explain = (title, stmt) => {
    if (!stmt) { report.plans.push({ title, missing: true }); return; }
    const args = stmt.params.length ? `(${stmt.params.join(', ')})` : '';
    const script = `prepare qa_q as ${stmt.sql};\nexplain (analyze, buffers) execute qa_q${args};\n`;
    const plan = execFileSync('docker', ['exec', '-i', C.PG, 'psql', '-U', 'qa', '-d', W, '-At', '-v', 'ON_ERROR_STOP=1'], { input: script, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const shown = plan.split('\n').map((l) => (l.length > 260 ? `${l.slice(0, 260)} …` : l)).join('\n');
    report.plans.push({ title, stmt, loggedMs: stmt.ms, sql: stmt.sql.length > 900 ? `${stmt.sql.slice(0, 700)} … ${stmt.sql.slice(-200)}` : stmt.sql, paramCount: stmt.params.length, plan: shown });
  };
  const pickStmt = (stmts, re) => stmts.filter((s) => re.test(s.sql)).sort((a, b) => b.ms - a.ms)[0];

  let s = await run('tx page 2 (cursor right after page 1)', () => api.get(`/transactions?limit=100&cursor=${second}`));
  explain('GET /transactions, 2nd page: main statement', pickStmt(s, /^SELECT "public"\."transactions"\."id", "public"\."transactions"\."householdId"/));
  await run('tx page at the middle', () => api.get(`/transactions?limit=100&cursor=${middle}`));
  s = await run('accounts', () => api.get('/accounts'));
  explain('GET /accounts: balance aggregate', pickStmt(s, /SUM\("public"\."postings"\."amount"\)/));
  explain('GET /accounts: has-movements group by', pickStmt(s, /GROUP BY "public"\."postings"\."accountId"(?!.*currency)/));
  s = await run('cards unassigned', () => api.get(`/cards/${card.id}/unassigned-movements`));
  explain('GET /cards/:id/unassigned-movements: worst statement', [...s].sort((a, b) => b.ms - a.ms)[0]);
  s = await run('installment 12 (card recalculation)', () => api.post('/transactions/installment-purchase', { cardId: card.id, categoryId: meta.expCats[4], totalAmount: '120.00', installmentCount: 12, currency: 'EUR', purchaseDate: meta.today, description: 'explain' }));
  explain('Card recalculation aggregate (runs once per installment / card line)', pickStmt(s, /COALESCE\(SUM\(-p\.amount\)/));
  const { content } = I.csv(100, 4242, meta.today);
  let batch;
  s = await run('import preview 100 lines', async () => { const r = await I.longPost(api.cookie, '/imports', { accountId: meta.accounts.main.id, filename: 'x.csv', content, mapping: I.MAPPING }); batch = r.json; return r; });
  explain('Import preview: weak duplicate probe by account + amount (once per line)', pickStmt(s, /FROM "public"\."postings" LEFT JOIN "public"\."transactions" AS "j0" ON .*"postings"\."accountId" = \$1 AND "public"\."postings"\."amount" = \$2/));
  explain('Import preview: recorded card payment probe (once per negative line)', pickStmt(s, /"import_batches" AS "j2".*"postings"\."amount" = \$2/));
  s = await run('import confirm 100 lines', () => I.longPost(api.cookie, `/imports/${batch.batchId}/confirm`, { selections: batch.records.map((r) => ({ recordId: r.id, categoryId: meta.expCats[4] })) }));
  explain('Import confirm: copies already on the account (once per line)', pickStmt(s, /FROM "public"\."imported_records" LEFT JOIN "public"\."transactions"/));
  explain('Import confirm: position inside the batch (once per line)', pickStmt(s, /"imported_records"\."lineNumber" <= \$2/));

  // EXPERIMENT on this throwaway clone only: would candidate indexes change the per-line probes?
  const probes = [['weak duplicate probe', report.plans.find((x) => x.title.startsWith('Import preview: recorded card payment'))], ['copies on account', report.plans.find((x) => x.title.startsWith('Import confirm: copies'))]];
  const again = (stmt) => { const args = stmt.params.length ? `(${stmt.params.join(', ')})` : ''; return execFileSync('docker', ['exec', '-i', C.PG, 'psql', '-U', 'qa', '-d', W, '-At', '-v', 'ON_ERROR_STOP=1'], { input: `prepare qa_q as ${stmt.sql};\nexplain (analyze, buffers) execute qa_q${args};\n`, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); };
  const figures = (plan) => ({ executionMs: Number(plan.match(/Execution Time: ([\d.]+)/)?.[1]), buffers: Number(plan.match(/Buffers: shared hit=(\d+)/)?.[1]), usesCandidate: /qa_candidate/.test(plan), seqScans: (plan.match(/Seq Scan on \w+/g) ?? []) });
  const median = (stmt) => { const runs = Array.from({ length: 7 }, () => figures(again(stmt))); runs.sort((a, b) => a.executionMs - b.executionMs); return runs[3]; };
  report.indexExperiment = probes.filter(([, p]) => p?.stmt).map(([name, p]) => ({ name, before: median(p.stmt) }));
  C.psql(W, 'create index qa_candidate_postings_account_amount on postings ("accountId", amount)');
  C.psql(W, 'create index qa_candidate_imported_date_amount on imported_records ("parsedDate", "parsedAmount")');
  C.psql(W, 'analyze postings, imported_records');
  probes.filter(([, p]) => p?.stmt).forEach(([, p], i) => { report.indexExperiment[i].after = median(p.stmt); });
  for (const p of report.plans) delete p.stmt;
  // index usage after everything above, on this clone only
  report.indexes = C.rows(W, `select s.relname, s.indexrelname, s.idx_scan, pg_size_pretty(pg_relation_size(s.indexrelid)) from pg_stat_user_indexes s where s.relname in ('transactions','postings','imported_records','card_statements','installments','audit_events','import_batches') order by 1,2`);
} finally {
  await srv.stop();
  C.saveJson(`explain-${DB}.json`, report);
  writeFileSync(`${C.DIR}/evidence/explain-${DB}.txt`, report.plans.map((p) => `### ${p.title}\n${p.missing ? 'not captured' : `logged ${p.loggedMs} ms, ${p.paramCount} parameters\n${p.sql}\n\n${p.plan}`}\n`).join('\n'));
  I.dropDb(W);
}
console.log(JSON.stringify({ indexExperiment: report.indexExperiment }));
