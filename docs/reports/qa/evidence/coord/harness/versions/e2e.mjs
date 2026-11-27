// QA-001: end to end, does the "newer version" restore guard act under a given installed version?
// Needs a FRESH isolated test stack (project home-erp-test*). It restores data in that stack.
// env: COMPOSE_PROJECT_NAME BACKUP_HOST_DIR HOME_ERP_VERSION (installed)   usage: node e2e.mjs <baseUrl> <srcDir>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [base, src] = process.argv.slice(2);
const { COMPOSE_PROJECT_NAME: project, BACKUP_HOST_DIR: hostDir, HOME_ERP_VERSION: installed } = process.env;
if (!/^home-erp-test[a-z0-9]*$/.test(project ?? '') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base ?? '')) throw new Error('refused: isolated test stack on loopback only');
const { createClient, uniqueEmail, PASSWORD } = await import(path.join(src, 'scripts/lib/client.mjs'));
const sql = (q) => execFileSync('docker', ['compose', '-p', project, '-f', 'deploy/compose.prod.yaml', 'exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "${q.replace(/"/g, '\\"')}"`], { encoding: 'utf8', cwd: src }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const A = createClient(base);
const email = uniqueEmail('versoes');
const reg = await A.post('/auth/register', { email, password: PASSWORD, displayName: 'QA' });
if (![200, 201].includes(reg.status)) throw new Error(`register ${reg.status}`);
sql(`update instance_settings set "adminUserId" = (select id from users where email = '${email}')`);
const login = () => A.post('/auth/login', { email, password: PASSWORD });
const ensure = async () => { if ((await A.get('/accounts')).status === 401) await login(); };
const waitJob = async (id) => {
  for (let i = 0; i < 900; i++) {
    let r = await A.get(`/backup/jobs/${id}`);
    if (r.status === 401) { await login(); r = await A.get(`/backup/jobs/${id}`); }
    if (typeof r.json?.status === 'string' && r.json.status !== 'running') return r.json;
    await sleep(300);
  }
  throw new Error('job timeout');
};
const job = async (url, body) => {
  await ensure();
  const r = await A.post(url, body);
  return r.status === 202 ? waitJob(r.json.id) : { status: `http-${r.status}`, error: r.text };
};

const acc = await A.post('/accounts', { name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '100.00', openingBalanceDate: '2026-09-30' });
const made = await job('/backup/backups');
if (made.status !== 'succeeded') throw new Error(`backup: ${made.status} ${made.error}`);
const dir = (n) => path.join(hostDir, n);
const info = fs.readFileSync(path.join(dir(made.backupName), 'INFO.txt'), 'utf8').trim();
const clone = 'home-erp-20980103T000000Z';
fs.cpSync(dir(made.backupName), dir(clone), { recursive: true });
fs.writeFileSync(path.join(dir(clone), 'INFO.txt'), info.replace(/app_version=\S+/, 'app_version=9.9.9') + '\n');
const sum = (f) => createHash('sha256').update(fs.readFileSync(path.join(dir(clone), f))).digest('hex');
fs.writeFileSync(path.join(dir(clone), 'SHA256SUMS'), ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt'].map((f) => `${sum(f)}  ${f}`).join('\n') + '\n');

// A change made after the backup: it disappears only if the restore really ran.
const marker = await A.post('/accounts', { name: 'Criada depois do backup', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1.00', openingBalanceDate: '2026-09-30' });
const accountsBefore = sql('select count(*) from financial_accounts');
const rehearse = await job(`/backup/backups/${clone}/rehearse`, {});
const restore = await job(`/backup/backups/${clone}/restore`, { confirm: `RESTAURAR ${clone}`, password: PASSWORD, acknowledge: [] });
// measure only after maintenance has ended
for (let i = 0; i < 600; i++) {
  const m = await (await fetch(`${base}/api/v1/maintenance`)).json().catch(() => null);
  if (m && m.active === false) break;
  await sleep(500);
}
await ensure();
const history = (await A.get('/backup/jobs')).json.filter((j) => j.kind !== 'backup').map((j) => `${j.kind}:${j.status}`);
const maintenanceActive = (await (await fetch(`${base}/api/v1/maintenance`)).json()).active;
const accountsAfter = sql('select count(*) from financial_accounts');
console.log(JSON.stringify({
  installed,
  recordedByThisInstall: /app_version=(\S+)/.exec(info)?.[1],
  clonedBackupClaims: '9.9.9',
  setup: { account: acc.status, marker: marker.status },
  rehearseWithoutAck: rehearse.status,
  restoreWithoutAck: restore.status,
  restoreError: restore.error ? String(restore.error).slice(0, 150) : null,
  maintenanceActive,
  jobHistory: history,
  accountsBeforeAfter: `${accountsBefore} -> ${accountsAfter}`,
}));
