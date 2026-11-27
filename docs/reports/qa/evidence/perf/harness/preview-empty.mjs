// Serial preview of a large file on an otherwise EMPTY base, nothing else running: how often does the
// 5 s transaction expire? Each repetition: fresh clone of the same empty base, new API process.
// usage: node preview-empty.mjs <lines> <reps>
import { execFileSync } from 'node:child_process';
import * as C from './lib/common.mjs';
import * as I from './lib/import.mjs';

const LINES = Number(process.argv[2] ?? 5000);
const REPS = Number(process.argv[3] ?? 5);
const T = 'empty_t';
const W = 'empty_w';
const file = `preview-empty-${LINES}.json`;
const results = C.loadJson(file)?.results ?? [];
// hard overall bound: this harness never waits for ever
const watchdog = setTimeout(() => { console.log('WATCHDOG: overall time limit reached'); process.exit(3); }, 9 * 60_000);

let accountId = C.loadJson('preview-empty-template.json')?.accountId;
if (!C.one('qa', `select 1 from pg_database where datname='${T}'`)) {
  C.psql('qa', `create database ${T}`);
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: `${C.REPO}/apps/api`, env: { ...process.env, DATABASE_URL: C.dbUrl(T) }, stdio: 'ignore' });
  const srv = C.startApi(T, { tag: 'empty-template' });
  try {
    await srv.ready;
    const api = C.client();
    await C.must(api.post('/auth/register', { email: C.ADMIN, password: C.PASSWORD, displayName: 'QA', baseCurrency: 'EUR' }), 'register');
    accountId = (await C.must(api.post('/accounts', { name: 'Conta sintética', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000000.00' }), 'account')).id;
    C.saveJson('preview-empty-template.json', { accountId });
  } finally { await srv.stop(); }
}
for (let k = 0; k < REPS; k++) {
  const rep = results.length + 1;
  I.cloneDb(T, W);
  const tag = `preview-empty-${LINES}-${rep}`;
  const srv = C.startApi(W, { tag });
  try {
    await srv.ready;
    const api = C.client();
    await C.login(api);
    const before = C.host(`${tag} before`, [srv.pid]);
    const res0 = I.residue(W);
    C.statsReset(W);
    const r = await I.longPost(api.cookie, '/imports', { accountId, filename: 'e.csv', content: I.csv(LINES, 990000 + rep).content, mapping: I.MAPPING });
    const stats = C.statsTotals(W);
    const res1 = I.residue(W);
    const delta = Object.fromEntries(Object.keys(res1).map((x) => [x, res1[x] - res0[x]]));
    // storage dir is per database name and survives the drop of a clone: only the delta of this request counts
    const insertPhaseMs = r.status < 300 ? Number(C.one(W, 'select round(extract(epoch from max("createdAt") - min("createdAt"))*1000) from imported_records')) : null;
    const atomic = r.status < 300 ? delta.batches === 1 && delta.records === LINES && delta.fileObjects === 1 && delta.storedFiles === 1 : Object.values(delta).every((v) => v === 0);
    const after = C.host(`${tag} after`, [srv.pid]);
    const row = { rep, lines: LINES, status: r.status, ms: Math.round(r.ms), insertPhaseMs, dbMs: Math.round(stats.execMs + stats.planMs), queries: stats.calls, atomic, delta, p2028LogLines: I.p2028InLog(tag), foreignCpu: [before.foreignCpu, after.foreignCpu] };
    results.push(row);
    C.saveJson(file, { lines: LINES, results });
    console.log(JSON.stringify(row));
  } finally {
    await srv.stop();
    I.dropDb(W);
  }
}
clearTimeout(watchdog);
console.log(`${LINES} lines: ${results.filter((x) => x.status >= 500).length} failures in ${results.length}`);
