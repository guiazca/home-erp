// BKP-007 / BKP-010 / BKP-011 cross-check (independent repro, written from the claims only).
// node XBKP-bkp007-010-011.mjs <stackN> <ver> [trials=3]
// Fresh stack assumed. Pauses the UNMODIFIED restore-live.sh between the two ALTER DATABASE
// RENAMEs by PATH-shimming `psql` to pause on CONTENT match (not call count, not a script edit),
// then SIGKILLs the whole process tree to simulate a crash, then repeats the restore (as the
// documented recovery path says to). Exit 1 = BKP-007 defect observed on any trial.
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import { stack, context, job, sleep, X, ADMIN, PASSWORD, createClient } from '../harness/xlib.mjs';
const [n, ver, TRIALS = '3'] = process.argv.slice(2);
const s = stack(n, ver); const Q = '/data/agent/qa';
const sh = `${X}/harness/stack.sh`;
const putFile = (dst, body) => { const r = s.dcRaw(['exec', '-T', 'backup-agent', 'bash', '-c', `mkdir -p $(dirname ${dst}) && cat > ${dst} && chmod 755 ${dst}`], { input: body }); if (r.status) throw new Error(r.stderr); };
const srcDir = ver === '0.3.0' ? 'src-030' : 'src-040';
for (const f of ['lib.sh', 'backup.sh', 'verify-backup.sh', 'restore-isolated.sh', 'restore-live.sh', 'reconcile-access.sql']) {
  const p = `${X}/${srcDir}/deploy/scripts/${f}`;
  if (fs.existsSync(p)) putFile(`${Q}/scripts/${f}`, fs.readFileSync(p));
}
const diffCheck = s.agent(`diff -q ${Q}/scripts/restore-live.sh /opt/home-erp/scripts/restore-live.sh && echo SAME`);
console.log('copy used for the run is byte-identical to the shipped script:', diffCheck.stdout.trim() || diffCheck.stderr.trim());

const PSQL_SHIM = `#!/bin/bash\nfor a in "$@"; do\n  if [[ "$a" == 'ALTER DATABASE "homeerp_restore_'*'" RENAME TO "homeerp"' ]]; then\n    touch ${Q}/at-barrier\n    for i in $(seq 1 900); do [ -e ${Q}/go ] && break; /bin/sleep 0.1; done\n    break\n  fi\ndone\nexec /usr/bin/psql "$@"\n`;
const PGBIN = ver === '0.3.0' ? '' : '';
const dbList = () => s.sql("select datname, datallowconn from pg_database where datname like 'homeerp%' order by 1", 'postgres');
const resetDbs = () => { for (const l of dbList().split('\n')) { const name = l.split('|')[0]; if (name !== 'homeerp') s.sql(`select pg_terminate_backend(pid) from pg_stat_activity where datname='${name}'; alter database "${name}" with allow_connections true; drop database if exists "${name}" with (force);`, 'postgres'); } };
const preRestoreDirs = () => s.agent(`ls -1d /data/files/.pre-restore-* 2>/dev/null`).stdout.trim().split('\n').filter(Boolean);
const resetFiles = () => { for (const d of preRestoreDirs()) s.agent(`rm -rf -- '${d}'`); };

async function startInterruptedRestore(dir) {
  s.agent(`rm -rf ${Q}/at-barrier ${Q}/go ${Q}/bin`); putFile(`${Q}/bin/psql`, PSQL_SHIM);
  const child = spawn(sh, [n, ver, 'dc', 'exec', '-T', '-e', `HOME_ERP_VERSION=${ver}`, 'backup-agent', 'bash', '-c',
    `${s.agentPrelude} PATH=${Q}/bin:$PATH MAINTENANCE_FILE=/data/agent/maintenance.json ${Q}/scripts/restore-live.sh ${dir} --maintenance 2>&1`]);
  let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const lim = Date.now() + 90000;
  while (s.agent(`test -e ${Q}/at-barrier`).status !== 0) { if (Date.now() > lim) { try { child.kill('SIGKILL'); } catch {} throw new Error('barrier not reached: ' + out.slice(-800)); } await sleep(200); }
  return { child, getOut: () => out };
}
function killRestoreProcessTree() {
  // True interruption, not the script's own cleanup: SIGKILL every process still matching
  // restore-live.sh/the psql shim. No `pkill`/`ps` in this minimal image, so walk /proc directly.
  const r = s.agent(`for p in /proc/[0-9]*; do pid=\${p#/proc/}; c=$(tr '\\0' ' ' < "$p/cmdline" 2>/dev/null); case "$c" in *qa/scripts/restore-live.sh*|*qa/bin/psql*) kill -9 "$pid" ;; esac; done; true`);
  return r.stdout;
}
async function repeatRestore(dir, { ack = '' } = {}) {
  s.agent(`rm -rf ${Q}/go`);
  const prelude = `${s.agentPrelude} MAINTENANCE_FILE=/data/agent/maintenance.json ${ack ? `COMPAT_ACK=${ack} ` : ''}`;
  const r = s.dcRaw(['exec', '-T', '-e', `HOME_ERP_VERSION=${ver}`, 'backup-agent', 'bash', '-c', `${prelude}${Q}/scripts/restore-live.sh ${dir} --maintenance 2>&1`]);
  return { code: r.status, out: r.stdout };
}

let det = { bkp007: 0, bkp011: 0 };
const backupsDir = s.backupsDir;
async function login(pw) { const cl = createClient(s.BASE); const r = await cl.post('/auth/login', { email: ADMIN, password: pw }); return { status: r.status, cl }; }
async function register() {
  const cl = createClient(s.BASE);
  const r = await cl.post('/auth/register', { email: ADMIN, password: PASSWORD, displayName: 'Admin QA' });
  // 409 = account already exists; 403 = registration closed (D12 always closes it on a restore) --
  // either way the admin from an earlier trial is already there, so just proceed to log in.
  if (r.status > 201 && r.status !== 409 && r.status !== 403) throw new Error(`register ${r.status} ${r.text}`);
  return cl;
}

for (let i = 0; i < Number(TRIALS); i++) {
  console.log(`\n=== ${ver} trial ${i} ===`);
  resetDbs(); resetFiles(); s.agent('rm -f /data/agent/maintenance.json /data/agent/operation.lock');
  for (const e of fs.readdirSync(backupsDir)) fs.rmSync(`${backupsDir}/${e}`, { recursive: true, force: true });
  if (!dbList().split('\n').some((l) => l.startsWith('homeerp|'))) {
    // Each trial's interruption can leave "homeerp" itself absent; get back to a clean,
    // usable baseline the same way an operator would: restart the API (its entrypoint
    // runs `prisma migrate deploy`, which this audit separately found creates it fresh -- see BKP-010).
    console.log('  (harness) homeerp is absent after the previous trial; restarting api to get a clean db before this trial');
    s.dc('restart', 'api');
    for (let w = 0; w < 30 && !dbList().split('\n').some((l) => l.startsWith('homeerp|')); w++) await sleep(1000);
  }
  const HAS_PW_API = ver !== '0.3.0';
  const P0 = PASSWORD, P1 = `current-pw-${i}-111111`;
  await register();
  let { status, cl } = await login(PASSWORD);
  if (status !== 200) throw new Error('cannot login as admin at trial start');
  await cl.put('/backup/config', { retention: { keepLast: 365 } });
  const b = await job(cl, '/backup/backups');
  if (b.status !== 'succeeded') throw new Error('baseline backup failed: ' + JSON.stringify(b));
  const B = b.backupName;
  console.log(`baseline backup ${B} taken (password P0${HAS_PW_API ? '' : '; 0.3.0 has no password-change API, so P1 is skipped'})`);
  if (HAS_PW_API) {
    const chg1 = await cl.post('/auth/password', { currentPassword: P0, newPassword: P1 });
    if (chg1.status > 201) throw new Error('could not set P1: ' + chg1.status + ' ' + chg1.text);
    const okP1 = (await login(P1)).status === 200;
    console.log(`current password changed to P1 after the backup (POST /auth/password); login with P1 now: ${okP1}`);
  }

  console.log('attempt 1: direct restore-live.sh (unmodified, byte-identical copy), paused and KILLED between the two ALTER DATABASE RENAMEs');
  const { getOut } = await startInterruptedRestore(`/backups/default/${B}`);
  console.log('  barrier reached (first RENAME has committed; second has not started)');
  killRestoreProcessTree();
  await sleep(1500);
  // Verify the OS lock is actually free (not a self-matching process grep): try to take it ourselves.
  const lockFree = s.agent(`exec 9>/data/agent/operation.lock; flock -n 9 && echo FREE`).stdout.includes('FREE');
  if (!lockFree) throw new Error('kill did not release the operation lock (process tree still alive)');
  console.log('  confirmed: the flock on operation.lock is free (true kill freed it, not a graceful exit/cleanup)');
  const afterKill = dbList();
  console.log('  pg_database after kill:\n   ' + afterKill.replace(/\n/g, '\n   '));
  const oldDb1 = afterKill.split('\n').map((l) => l.split('|')[0]).find((x) => /^homeerp_pre_restore_\d{8}T\d{6}Z$/.test(x));
  const newDb1 = afterKill.split('\n').map((l) => l.split('|')[0]).find((x) => /^homeerp_restore_\d{8}T\d{6}Z$/.test(x));
  const dbExists = afterKill.split('\n').some((l) => l.startsWith('homeerp|'));
  console.log(`  homeerp exists=${dbExists} oldDb(true previous state)=${oldDb1} newDb(freshly restored)=${newDb1}`);
  if (dbExists || !oldDb1 || !newDb1) { console.log('  pre-condition for BKP-007/011 not met on this trial (interruption point missed) -- skipping verdict for this trial'); continue; }
  const preRestoreFolders1 = preRestoreDirs();
  console.log(`  .pre-restore-* folders present: ${preRestoreFolders1.join(', ')}`);
  // what password does oldDb1 (the true previous state) actually hold? Must be P1 (current-at-interruption).
  s.sql(`alter database "${oldDb1}" with allow_connections true;`, 'postgres');
  const oldDbHasP1 = s.sql(`select count(*) from users where email='${ADMIN}'`, oldDb1) !== '0';
  console.log(`  previous-state copy (${oldDb1}) is a real, queryable database with the admin user: ${oldDbHasP1}`);

  console.log('attempt 2: repeat the restore of the SAME backup (as the documented recovery path instructs), unmodified');
  let rep = await repeatRestore(`/backups/default/${B}`);
  console.log(`  plain repeat exit code=${rep.code}`);
  console.log('  ' + rep.out.split('\n').filter((l) => /^\[restore-live\]|AVISO|RESULT|FALHA/.test(l)).join('\n  '));
  let repeats = 1;
  if (rep.code !== 0 && /empty-target/.test(rep.out)) {
    console.log('  plain repeat refused ("empty-target": the live db genuinely has no migrations table). The docs list `recover.sh --allow-empty-target` as the operator ack for exactly this refusal -- trying that, as a real operator following the error message would.');
    rep = await repeatRestore(`/backups/default/${B}`, { ack: 'empty-target' }); repeats = 2;
    console.log(`  repeat with --allow-empty-target exit code=${rep.code}`);
    console.log('  ' + rep.out.split('\n').filter((l) => /^\[restore-live\]|AVISO|RESULT|FALHA/.test(l)).join('\n  '));
  } else if (rep.code !== 0) {
    console.log('  repeat did not converge; trying a second plain repeat, as the docs say "repeating recover.sh converges always"');
    rep = await repeatRestore(`/backups/default/${B}`); repeats = 2;
    console.log(`  repeat #2 exit code=${rep.code}`);
    console.log('  ' + rep.out.split('\n').filter((l) => /^\[restore-live\]|AVISO|RESULT|FALHA/.test(l)).join('\n  '));
  }
  const afterRepeat = dbList();
  const oldDb1StillThere = afterRepeat.split('\n').some((l) => l.startsWith(oldDb1 + '|'));
  const preRestoreFolders2 = preRestoreDirs();
  console.log(`  after ${repeats} repeat(s): homeerp exists=${afterRepeat.split('\n').some((l) => l.startsWith('homeerp|'))}; ${oldDb1} (the ONLY copy of the true previous state) still exists=${oldDb1StillThere}`);
  console.log(`  .pre-restore-* folders now: ${preRestoreFolders2.join(', ') || '(none)'} (had: ${preRestoreFolders1.join(', ')})`);
  if (rep.code === 0 && !oldDb1StillThere) { det.bkp007++; console.log('  => BKP-007: the recovery that just SUCCEEDED deleted the only remaining copy of the true previous state.'); }
  else if (rep.code !== 0) { console.log(`  => this version did not converge to a successful restore in ${repeats} repeat(s) from this exact interruption point (exit ${rep.code}); BKP-007's specific mechanism (success + cleanup deletes the old copy) was not observed here.`); }
  else { console.log('  => previous-state copy survived the repeat.'); }

  if (HAS_PW_API) {
    const loginP1 = (await login(P1)).status === 200;
    const loginP0 = (await login(P0)).status === 200;
    console.log(`  admin login after recovery: with P1 (the real current password before any of this happened) = ${loginP1}; with P0 (the password at backup time) = ${loginP0}`);
    if (rep.code === 0 && loginP0 && !loginP1) { det.bkp011++; console.log('  => BKP-011: the backup-time password works again; the real current password (set after the backup, before the incident) does not.'); }
  } else {
    const loginP0 = (await login(P0)).status === 200;
    console.log(`  admin login after recovery with the only password this version ever had (P0) = ${loginP0} (0.3.0 has no password-change API, so P0==P1 always and this scenario cannot be told apart from a plain restore)`);
  }
}
console.log(`\n=== ${ver} summary: BKP-007 observed ${det.bkp007}/${TRIALS} trials; BKP-011 observed ${det.bkp011}/${TRIALS} trials ===`);
fs.writeFileSync(`${X}/evidence/bkp007-011-${ver}.json`, JSON.stringify(det));
process.exit(det.bkp007 > 0 || det.bkp011 > 0 ? 1 : 0);
