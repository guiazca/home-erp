// Interrupt a restore started from the application at a given phase, observe the state, then
// recover with the documented procedure (repeat the restore with recover.sh).
// Needs the QA image with pause points (harness/hooks) and a FRESH isolated stack.
//   node s8-interrupt.mjs <phase> <kill-agent|stack|kill-postgres>
import { BASE, createClient, freshAdmin, backup, sleep, log, sql, sqlTry, dc, dcTry, agentSh, docker, container, recover, maintenance, waitUp, databases, tableDigests, filesSnapshot, envFile, fs, path, A, HOST_DIR, PASSWORD } from './lib.mjs';

const [phase, how] = process.argv.slice(2);
const MARK = 'SO-NO-ESTADO-ATUAL';
const admin = await freshAdmin();
const cats = (await admin.get('/categories/flat')).json;
const expense = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const account = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00' })).json.id;
const spend = (d) => admin.post('/transactions/expense', { accountId: account, categoryId: expense, amount: '3.33', currency: 'EUR', date: '2026-10-05', description: d });
const imp = (tag) => admin.post('/imports', { accountId: account, filename: `${tag}.csv`, content: `Data;Descricao;Montante\n15-10-2026;LINHA ${tag};-1,00`, mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
await spend('no backup');
await imp('B1');
const b1 = (await backup(admin)).name;
const KEYS = ['users', 'households', 'financial_accounts', 'transactions', 'postings', 'import_batches', 'file_objects'];
const atBackup = Object.fromEntries(Object.entries(tableDigests()).filter(([k]) => ['transactions', 'postings', 'import_batches', 'file_objects', 'financial_accounts', 'categories'].includes(k)));
const filesAtBackup = filesSnapshot().split('--modes')[0].trim();
await spend(MARK);
await imp('ATUAL');
// The administrator changes the password AFTER the backup (D12: the current one must win).
const CURRENT = 'dummy-palavra-passe-atual-do-admin';
await admin.post('/auth/password', { currentPassword: PASSWORD, newPassword: CURRENT });

agentSh(`rm -f /data/agent/qa-hook-* /data/agent/qa-at-*; touch /data/agent/qa-hook-${phase}`);
const started = await admin.post(`/backup/backups/${b1}/restore`, { confirm: `RESTAURAR ${b1}`, password: CURRENT });
if (started.status !== 202) throw new Error(`restore refused ${started.status} ${started.text}`);
let paused = false;
for (let i = 0; i < 300 && !paused; i++) { paused = agentSh(`test -f /data/agent/qa-at-${phase} && echo y`).stdout.trim() === 'y'; if (!paused) await sleep(200); }
if (!paused) throw new Error(`never reached phase ${phase}`);
const jobState = () => JSON.parse(dc(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'cat', 'backup-agent', '/data/agent/state.json'])).jobs.find((j) => j.id === started.json.id);
const flag = () => dc(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'backup-agent', '-c', 'ls /data/agent/maintenance.json >/dev/null 2>&1 && echo on || echo off']).trim();

const obs = { phase, how, atInterruption: { maintenance: flag() } };
if (how === 'kill-agent') {
  docker('kill', '--signal=KILL', container('backup-agent'));
} else if (how === 'stack') {
  dc(['kill']);
} else if (how === 'kill-postgres') {
  docker('kill', '--signal=KILL', container('postgres'));
  agentSh(`rm -f /data/agent/qa-hook-${phase}`);
  for (let i = 0; i < 200; i++) { const s = JSON.parse(agentSh('cat /data/agent/state.json').stdout).jobs.find((j) => j.id === started.json.id); if (s.status !== 'running') break; await sleep(500); }
  obs.scriptLog = agentSh(`grep -E 'restore-live|FALHA|ERRO' /data/agent/logs/${started.json.id}.log | tail -6 | cut -c26-250`).stdout.trim().split('\n');
}
// Bring everything back the way a reboot / `up -d` would.
const hookFiles = () => dc(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'backup-agent', '-c', 'rm -f /data/agent/qa-hook-* /data/agent/qa-at-*']);
try { hookFiles(); } catch { /* retried after up */ }
if (how === 'stack') {
  const up = dcTry(['up', '-d', '--wait', '--wait-timeout', '90']);
  obs.stackUpExit = up.status;
} else {
  docker('start', container(how === 'kill-agent' ? 'backup-agent' : 'postgres'));
}
await sleep(5000);
const dbState = () => sql(`select datname, datallowconn from pg_database where datname like '${envFile.POSTGRES_DB}%' order by 1`, 'postgres').split('\n');
const markerIn = () => {
  const found = [];
  for (const line of dbState()) {
    const [db, allow] = line.split('|');
    if (allow !== 't') { found.push(`${db}:closed-to-connections`); continue; }
    const r = sqlTry(`select count(*) from transactions where description='${MARK}'`, db);
    if (r.code === 0 && r.out !== '0') found.push(`db:${db}`);
  }
  for (const n of fs.readdirSync(HOST_DIR).filter((x) => x.startsWith('home-erp'))) {
    const r = dcTry(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'backup-agent', '-c', `pg_restore -a -t transactions -f - /backups/default/${n}/db.dump | grep -c '${MARK}' || true`]);
    if (Number(r.stdout.trim()) > 0) found.push(`backup:${n}`);
  }
  return found;
};
obs.after = {
  maintenance: (await maintenance()).active,
  apiAccounts: (await createClient(BASE).get('/accounts').catch(() => ({ status: 0 }))).status,
  job: jobState()?.status,
  databases: dbState(),
  leftoverFiles: dc(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'backup-agent', '-c', "ls -A /data/files | grep '^\\.' || true"]).trim().split('\n').filter(Boolean),
  stateAtRisk: markerIn(),
};
log(obs);

// Documented recovery: repeat the restore with recover.sh. Add acknowledgements only if it refuses.
obs.recovery = [];
let ok = false;
for (const opts of [[], ['--skip-safety-backup'], ['--skip-safety-backup', '--allow-empty-target']]) {
  const r = recover(b1, opts);
  const why = r.out.split('\n').filter((l) => /FALHA|BLOQUEIA|exige|AVISO|INTERVEN|a base de destino|ERROR/i.test(l)).slice(-5);
  obs.recovery.push({ opts: opts.join(' ') || '(none)', exit: r.code, why });
  log(obs.recovery.at(-1));
  if (r.code === 0) { ok = true; break; }
}
if (ok) {
  dc(['up', '-d', '--wait', '--wait-timeout', '120']);
  await waitUp();
  await sleep(1500);
  const now = Object.fromEntries(Object.entries(tableDigests()).filter(([k]) => k in atBackup));
  const login = async (pw) => (await createClient(BASE).post('/auth/login', { email: admin.email, password: pw })).status;
  obs.recovered = {
    maintenance: (await maintenance()).active,
    ledgerEqualsBackup: JSON.stringify(now) === JSON.stringify(atBackup),
    filesEqualBackup: filesSnapshot().split('--modes')[0].trim() === filesAtBackup,
    adminCurrentPassword: await login(CURRENT),
    adminOldPasswordFromBackup: await login(PASSWORD),
    databases: dbState(),
    leftoverFiles: agentSh("ls -A /data/files | grep '^\\.' || true").stdout.trim().split('\n').filter(Boolean),
    stateBeforeRestoreStillExistsIn: markerIn(),
  };
  log(obs.recovered);
}
obs.converged = ok;
fs.mkdirSync(path.join(A, 'evidence', 'interrupt'), { recursive: true });
fs.writeFileSync(path.join(A, 'evidence', 'interrupt', `${phase}-${how}.json`), JSON.stringify(obs, null, 2));
const bad = !ok || !obs.recovered.ledgerEqualsBackup || !obs.recovered.filesEqualBackup || obs.recovered.adminCurrentPassword !== 200 || obs.recovered.adminOldPasswordFromBackup === 200;
log(`RESULT ${phase} ${how}: converged=${ok} ${ok ? JSON.stringify({ ledger: obs.recovered.ledgerEqualsBackup, files: obs.recovered.filesEqualBackup, currentPw: obs.recovered.adminCurrentPassword, oldPw: obs.recovered.adminOldPasswordFromBackup, optsNeeded: obs.recovery.at(-1).opts }) : ''}`);
process.exit(bad ? 1 : 0);
