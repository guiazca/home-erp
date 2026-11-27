// PostgreSQL dies during the swap of a restore started in the application. What does the product
// REPORT, is the write lock kept, and what happens after the usual restart of the stack?
// Needs the QA image with pause points; fresh isolated stack.
//   node s18-pg-dies-during-swap.mjs [phase=p7-no-database]
import { BASE, createClient, uniqueEmail, PASSWORD, freshAdmin, backup, sleep, log, sql, sqlTry, dc, dcTry, agentSh, docker, container, maintenance, waitUp, envFile, fs, path, A } from './lib.mjs';
const phase = process.argv[2] ?? 'p7-no-database';
const admin = await freshAdmin();
const cats = (await admin.get('/categories/flat')).json;
const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const acc = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00' })).json.id;
await admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '3.33', currency: 'EUR', date: '2026-10-05', description: 'no backup' });
await admin.post('/imports', { accountId: acc, filename: 'A.csv', content: 'Data;Descricao;Montante\n15-10-2026;LINHA A;-1,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
const b1 = (await backup(admin)).name;
await admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '4.44', currency: 'EUR', date: '2026-10-06', description: 'SO-NO-ESTADO-ATUAL' });
await admin.post('/imports', { accountId: acc, filename: 'B.csv', content: 'Data;Descricao;Montante\n16-10-2026;LINHA B;-2,00', mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' } });
const filesBefore = Number(sql('select count(*) from file_objects'));
agentSh(`touch /data/agent/qa-hook-${phase}`);
const s = await admin.post(`/backup/backups/${b1}/restore`, { confirm: `RESTAURAR ${b1}`, password: PASSWORD });
for (let i = 0; i < 300 && agentSh(`test -f /data/agent/qa-at-${phase} && echo y`).stdout.trim() !== 'y'; i++) await sleep(200);
docker('kill', '--signal=KILL', container('postgres'));
agentSh(`rm -f /data/agent/qa-hook-${phase}`);
let job;
for (let i = 0; i < 200; i++) { job = JSON.parse(agentSh('cat /data/agent/state.json').stdout).jobs.find((j) => j.id === s.json.id); if (job.status !== 'running') break; await sleep(500); }
const flag = agentSh('test -f /data/agent/maintenance.json && echo on || echo off').stdout.trim();
const says = agentSh(`grep -E 'restore-live. (ROLLBACK|falhou)' /data/agent/logs/${s.json.id}.log | cut -c26-200`).stdout.trim().split('\n');
const obs = { phase, jobStatus: job.status, jobMessage: job.error, scriptSays: says, maintenanceFlag: flag };
log(obs);
// PostgreSQL comes back (restart: unless-stopped / the operator starts it).
docker('start', container('postgres'));
await sleep(9000);
const dbs = () => sql(`select datname, datallowconn from pg_database where datname like '${envFile.POSTGRES_DB}%' order by 1`, 'postgres').split('\n');
const get = async (p) => (await createClient(BASE).get(p).catch(() => ({ status: 0 })));
obs.afterPostgresReturns = {
  databases: dbs(),
  maintenanceActive: (await maintenance()).active,
  loginStatus: (await createClient(BASE).post('/auth/login', { email: admin.email, password: PASSWORD }).catch(() => ({ status: 0 }))).status,
  storedFiles: agentSh("find /data/files -type f ! -path '*/.*' | wc -l").stdout.trim(),
  fileRowsBeforeRestore: filesBefore,
};
if (obs.afterPostgresReturns.databases.includes(`${envFile.POSTGRES_DB}|t`)) {
  const liveRows = sqlTry('select count(*) from file_objects');
  obs.afterPostgresReturns.fileRowsInLiveDb = liveRows.out;
  obs.afterPostgresReturns.liveDbHasPreRestoreData = sqlTry("select count(*) from transactions where description='SO-NO-ESTADO-ATUAL'").out;
}
log(obs.afterPostgresReturns);
// The ordinary next step of whoever sees errors: restart the stack.
dc(['restart']);
await waitUp(120_000);
await sleep(2500);
const stranger = createClient(BASE);
const email = uniqueEmail('estranho');
const pub = (await get('/instance/public')).json;
const reg = await stranger.post('/auth/register', { email, password: PASSWORD, displayName: 'Pessoa Estranha' }).catch(() => ({ status: 0 }));
if (reg.status < 300) await stranger.post('/auth/login', { email, password: PASSWORD });
obs.afterStackRestart = {
  databases: dbs(), maintenanceActive: (await maintenance()).active, registrationOpen: pub?.registrationOpen,
  strangerRegisters: reg.status,
  strangerIsInstanceAdmin: reg.status < 300 ? (await stranger.get('/backup/status')).status === 200 : false,
  strangerSeesBackups: reg.status < 300 ? ((await stranger.get('/backup/backups')).json?.length ?? 0) : 0,
  originalAdminLogin: (await createClient(BASE).post('/auth/login', { email: admin.email, password: PASSWORD })).status,
};
log(obs.afterStackRestart);
fs.mkdirSync(path.join(A, 'evidence', 'interrupt'), { recursive: true });
fs.writeFileSync(path.join(A, 'evidence', `BKP-010-${phase}.json`), JSON.stringify(obs, null, 2));
const falseReport = /anterior (foi )?reposto/.test(job.error ?? '') || says.some((l) => /estado anterior reposto/.test(l));
const defect = falseReport && flag === 'off';
log(defect ? 'DEFECT PRESENT: rollback reported as done although PostgreSQL was down; write lock removed' : 'defect absent');
process.exit(defect ? 1 : 0);
