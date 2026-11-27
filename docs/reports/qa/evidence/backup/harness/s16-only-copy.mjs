// A recovery run with the documented --skip-safety-backup is cut between the two renames
// (power loss), then repeated until it succeeds. Does ANY copy of the state that existed
// before the first run survive? Needs the QA image with pause points; fresh isolated stack.
import { freshAdmin, backup, sleep, log, sql, sqlTry, dc, dcTry, agentSh, docker, recover, envFile, spawn, SRC, PROJECT, fs, path, A, HOST_DIR } from './lib.mjs';
const admin = await freshAdmin();
const cats = (await admin.get('/categories/flat')).json;
const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const acc = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00' })).json.id;
const spend = (d) => admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '3.33', currency: 'EUR', date: '2026-10-05', description: d });
await spend('no backup');
const b1 = (await backup(admin)).name;
const MARK = 'SO-NO-ESTADO-ATUAL';
await spend(MARK);
dc(['stop', 'web', 'api', 'backup-agent']);
const volumeSh = (cmd) => dc(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'backup-agent', '-c', cmd]);
volumeSh('touch /data/agent/qa-hook-p7-no-database');
const first = spawn('bash', ['deploy/scripts/recover.sh', 'default', b1, '--skip-safety-backup'], { cwd: SRC, env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
let out = ''; first.stdout.on('data', (b) => (out += b)); first.stderr.on('data', (b) => (out += b));
first.stdin.end(`RESTAURAR ${b1}\n`);
for (let i = 0; i < 400 && !out.includes('[qa] paused at p7-no-database'); i++) await sleep(250);
if (!out.includes('[qa] paused')) throw new Error(`never paused:\n${out.slice(-1500)}`);
const runner = docker('ps', '--format', '{{.Names}}').split('\n').find((n) => n.startsWith(`${PROJECT}-backup-agent-run-`));
docker('kill', '--signal=KILL', runner);
await sleep(1500);
volumeSh('rm -f /data/agent/qa-hook-* /data/agent/qa-at-*');
const where = () => {
  const found = [];
  for (const line of sql(`select datname, datallowconn from pg_database where datname like '${envFile.POSTGRES_DB}%' order by 1`, 'postgres').split('\n')) {
    const [db, allow] = line.split('|');
    // A database left closed to connections is opened ONLY to count, then closed again.
    if (allow !== 't') sql(`alter database "${db}" with allow_connections true`, 'postgres');
    const r = sqlTry(`select count(*) from transactions where description='${MARK}'`, db);
    if (allow !== 't') sql(`alter database "${db}" with allow_connections false`, 'postgres');
    if (r.code === 0 && r.out !== '0') found.push(`db:${db}`);
  }
  for (const n of fs.readdirSync(HOST_DIR).filter((x) => x.startsWith('home-erp'))) {
    if (Number(volumeSh(`pg_restore -a -t transactions -f - /backups/default/${n}/db.dump | grep -c '${MARK}' || true`).trim()) > 0) found.push(`backup:${n}`);
  }
  return found;
};
const dbs = () => sql(`select datname, datallowconn from pg_database where datname like '${envFile.POSTGRES_DB}%' order by 1`, 'postgres').split('\n');
const afterCut = { databases: dbs(), markerIn: where() };
log('after the cut:', afterCut);
const attempts = [];
for (const opts of [[], ['--skip-safety-backup'], ['--skip-safety-backup', '--allow-empty-target']]) {
  const r = recover(b1, opts);
  attempts.push({ opts: opts.join(' ') || '(none)', exit: r.code });
  log(attempts.at(-1));
  if (r.code === 0) break;
}
const end = { databases: dbs(), markerIn: where() };
log('after the successful repetition:', end);
fs.writeFileSync(path.join(A, 'evidence', 'BKP-007-only-copy.json'), JSON.stringify({ afterCut, attempts, end }, null, 2));
const lost = end.markerIn.length === 0;
log(lost ? 'DEFECT PRESENT: the only copy of the previous state was destroyed by the recovery procedure' : 'a copy survives');
process.exit(lost ? 1 : 0);
