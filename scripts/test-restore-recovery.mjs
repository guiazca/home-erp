#!/usr/bin/env node
// A live restore that fails or is cut must never claim more than it knows, nor
// delete a copy of the data it cannot prove disposable (QA-001 BKP-007, BKP-010).
//
//   node scripts/test-restore-recovery.mjs
//
// Needs Docker. Runs the real restore-live.sh in "direct" mode, in the
// backup-agent image, against a disposable PostgreSQL with the real migrations
// and a synthetic installation. A psql wrapper injects the faults at exact steps.
// Everything it creates is named home-erp-test-rrc* and is removed at the end.
// AGENT_IMAGE reuses an already built backup-agent image.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecker } from './lib/client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = `home-erp-test-rrc${process.pid}`;
const NET = `${RUN}-net`;
const PG = `${RUN}-pg`;
const AGENT = `${RUN}-agent`;
const IMAGE = process.env.AGENT_IMAGE ?? 'home-erp-test-rrc-agent:local';
const PASSWORD = 'dummy-recovery-only';
const SCRIPTS = '/opt/home-erp/scripts';
const FLAG = '/data/agent/maintenance.json';
const CONTROL = 'control-written-after-the-backup';

const t = createChecker('restore recovery (disposable Docker environment)');
const { check, section } = t;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const quiet = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const sh = (script) => quiet('exec', AGENT, 'bash', '-c', script);
const must = (script) => {
  const r = sh(script);
  if (r.status !== 0) throw new Error(`agent command failed (${r.status}): ${script}\n${r.stdout}${r.stderr}`);
  return r.stdout.trim();
};
const writeInAgent = (file, content, mode = '644') => {
  const r = spawnSync('docker', ['exec', '-i', AGENT, 'bash', '-c', `cat > ${file} && chmod ${mode} ${file}`], { input: content, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`could not write ${file}: ${r.stderr}`);
};

/** SQL through the real client, never through the fault injector. */
const sql = (query, db = 'postgres') => {
  const r = spawnSync('docker', ['exec', '-i', AGENT, '/inject/real/psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db], { input: query, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`sql failed: ${query}\n${r.stderr}`);
  return r.stdout.trim();
};
const databases = () => sql("select datname from pg_database where datname like 'homeerp%' and datname not in ('homeerp_seed', 'homeerp_schema') order by 1").split('\n').filter(Boolean);
const copies = () => databases().filter((d) => d.startsWith('homeerp_pre_restore_'));
/** A database left closed to connections still holds its data: it is reopened to be read. */
const hasControl = (db) => {
  try {
    sql(`alter database "${db}" with allow_connections true`);
    return sql(`select count(*) from households where name = '${CONTROL}'`, db) === '1';
  } catch {
    return false;
  }
};
const anyDatabaseHasControl = () => databases().some(hasControl);
const flagExists = () => sh(`test -f ${FLAG}`).status === 0;
const oldFileDirs = () => must('ls -1A /data/files | grep "^\\.pre-restore-" || true').split('\n').filter(Boolean);

let backupDir = '';

/** The installation as it is before each case: data, a file, and a control row newer than the backup. */
function reset() {
  must(`rm -f /inject/fault /inject/pg-down ${FLAG}; find /data/files -mindepth 1 -delete; mkdir -p /data/files/h; printf synthetic > /data/files/h/original`);
  for (const db of databases()) sql(`drop database "${db}" with (force)`);
  sql('create database homeerp template homeerp_seed');
  sql(`insert into households (id, name, "updatedAt") values (gen_random_uuid(), '${CONTROL}', now())`, 'homeerp');
}

/** Runs the live restore; `fault` is "<action>|<text that the psql call contains>". */
function restore({ fault, env = '' } = {}) {
  must('rm -f /inject/pg-down /inject/fault');
  if (fault) writeInAgent('/inject/fault', `${fault}\n`);
  const r = sh(`PATH=/inject/bin:$PATH ${env} MAINTENANCE_FILE=${FLAG} MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/restore-live.sh ${backupDir} --maintenance 2>&1`);
  const injected = sh('test -f /inject/fault').status !== 0;
  must('rm -f /inject/pg-down /inject/fault');
  return { status: r.status, output: r.stdout, injected: Boolean(fault) && injected };
}

function setUp() {
  if (!process.env.AGENT_IMAGE) {
    console.log(`building ${IMAGE}`);
    execFileSync('docker', ['build', '-q', '-f', 'deploy/Dockerfile.backup-agent', '-t', IMAGE, '.'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  docker('network', 'create', NET);
  docker('run', '-d', '--name', PG, '--network', NET, '--tmpfs', '/var/lib/postgresql/data', '-p', '127.0.0.1::5432',
    '-e', `POSTGRES_PASSWORD=${PASSWORD}`, '-e', 'POSTGRES_DB=homeerp', 'postgres:17-bookworm');
  for (let i = 0; ; i++) {
    if (quiet('exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'homeerp', '-q').status === 0) break;
    if (i > 300) throw new Error('PostgreSQL did not become ready');
    spawnSync('sleep', ['0.2']);
  }
  const port = docker('port', PG, '5432/tcp').split('\n')[0].split(':').pop();
  execFileSync('pnpm', ['--filter', '@home-erp/api', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, DATABASE_URL: `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/homeerp?schema=public` },
  });

  const owned = (dir) => ['--tmpfs', `${dir}:uid=1000,gid=1000,exec`];
  docker('run', '-d', '--name', AGENT, '--network', NET, '--entrypoint', 'sleep',
    '-v', `${path.join(ROOT, 'deploy/scripts')}:${SCRIPTS}:ro`,
    ...owned('/data/files'), ...owned('/data/agent'), ...owned('/backups'), ...owned('/inject'),
    '-e', 'HOME_ERP_MODE=direct', '-e', `PGHOST=${PG}`, '-e', 'PGUSER=postgres', '-e', `PGPASSWORD=${PASSWORD}`, '-e', 'PGDATABASE=homeerp',
    '-e', 'FILES_DIR=/data/files', '-e', 'OPERATION_LOCK=/data/agent/operation.lock', '-e', 'HOME_ERP_VERSION=0.4.0',
    IMAGE, 'infinity');

  must('mkdir -p /inject/bin /inject/real && ln -s "$(command -v psql)" /inject/real/psql');
  // `down`: the server stops answering from this call on. `fail`: only this call
  // fails. `cut`: the whole script is killed before this call, as by a power cut.
  writeInAgent('/inject/bin/psql', `#!/usr/bin/env bash
if [[ -f /inject/pg-down ]]; then echo 'psql: error: connection refused (injected)' >&2; exit 2; fi
if [[ -f /inject/fault ]]; then
  IFS='|' read -r action pattern < /inject/fault
  if [[ "$*" == *"$pattern"* ]]; then
    rm -f /inject/fault
    case "$action" in
      down) touch /inject/pg-down; echo 'psql: error: connection refused (injected)' >&2; exit 2 ;;
      fail) echo 'psql: error: injected failure' >&2; exit 1 ;;
      cut) kill -9 "$PPID"; exit 1 ;;
    esac
  fi
fi
exec /inject/real/psql "$@"
`, '755');

  sql('create database homeerp_schema template homeerp');
  sql(`insert into users (id, email, "passwordHash", "displayName", "updatedAt")
       values (gen_random_uuid(), 'dummy@example.test', 'dummy-hash', 'Dummy', now())`, 'homeerp');
  sql(`insert into households (id, name, "updatedAt") values (gen_random_uuid(), 'dummy-household', now())`, 'homeerp');
  must('mkdir -p /data/files/h && printf synthetic > /data/files/h/original');
  const made = must(`BACKUP_DIR=/backups ${SCRIPTS}/backup.sh 2>&1`);
  backupDir = `/backups/${/^RESULT name=(\S+)/m.exec(made)[1]}`;
  sql('create database homeerp_seed template homeerp');
}

const FIRST_RENAME = 'RENAME TO "homeerp_pre_restore_';
const SECOND_RENAME = 'RENAME TO "homeerp"';
const REOPEN = 'ALTER DATABASE "homeerp" WITH ALLOW_CONNECTIONS true';
const FINAL_CHECK = "-d homeerp -c select 'users'";

function controls() {
  section('A. Controls');
  reset();
  const ok = restore();
  check('a restore succeeds and lifts the write block', [0, false], [ok.status, flagExists()]);
  if (ok.status !== 0) console.log(ok.output.split('\n').slice(-15).join('\n'));
  check('the replaced state is kept, with the newer data', [1, true], [copies().length, copies().length === 1 && hasControl(copies()[0])]);

  reset();
  const rolled = restore({ env: 'RESTORE_TEST_FAIL_AFTER_SWAP=1' });
  check('a failure with PostgreSQL up rolls back: exit 2, block lifted', [2, false], [rolled.status, flagExists()]);
  check('the previous state is really back', [['homeerp'], true], [databases(), hasControl('homeerp')]);
}

/** QA-001 BKP-010: PostgreSQL stops answering at each step of the swap. */
function postgresDown() {
  section('B. PostgreSQL stops answering during the swap');
  for (const [label, pattern] of [
    ['at the first rename', FIRST_RENAME],
    ['at the second rename', SECOND_RENAME],
    ['when reopening the database', REOPEN],
    ['at the final verification', FINAL_CHECK],
  ]) {
    reset();
    const r = restore({ fault: `down|${pattern}` });
    check(`${label}: the fault was injected`, true, r.injected);
    check(`${label}: exit 3, the state is uncertain`, 3, r.status);
    check(`${label}: the write block stays`, true, flagExists());
    check(`${label}: it never says the previous state was put back`, false, /estado anterior reposto/.test(r.output));
    check(`${label}: no copy of the newer data was destroyed`, true, anyDatabaseHasControl());
  }

  reset();
  const asked = restore({ fault: "fail|datname='homeerp'" });
  check('a first query that fails is not «the database does not exist»: nothing is changed', [1, ['homeerp'], true], [asked.status, databases(), hasControl('homeerp')]);
}

/** QA-001 BKP-007: the restore is cut between the two renames. */
function interrupted() {
  for (const [label, emptyDatabaseAppears] of [['C. Cut between the renames, then run again', false], ['D. The same, after the stack created an empty database', true]]) {
    section(label);
    reset();
    const cut = restore({ fault: `cut|${SECOND_RENAME}` });
    check('the cut happened between the renames', [true, false, 1], [cut.injected, databases().includes('homeerp'), copies().length]);
    const left = copies()[0];
    if (emptyDatabaseAppears) sql('create database homeerp template homeerp_schema');

    // The documented recovery: `recover.sh --allow-empty-target`, since the database may be missing.
    const again = restore({ env: 'COMPAT_ACK=empty-target' });
    check('running again refuses, and says nothing was changed', [1, true], [again.status, /nada foi alterado/i.test(again.output)]);
    check('it names the copy left by the interrupted restore', true, Boolean(left) && again.output.includes(left));
    check('that copy is intact, with the newer data', [true, true], [copies().includes(left), copies().includes(left) && hasControl(left)]);
    check('the write block stays', true, flagExists());

    // The printed instructions are what the owner has to go on: follow them as written.
    const commands = again.output.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('ALTER DATABASE '));
    check('it prints the commands that put the copy back', true, commands.length >= 2);
    for (const command of commands) sql(command);
    check('following them brings the previous state back', true, databases().includes('homeerp') && hasControl('homeerp'));
    const retry = restore({ env: 'COMPAT_ACK=empty-target' });
    check('the restore then succeeds', 0, retry.status);
    if (retry.status !== 0) console.log(retry.output.split('\n').slice(-12).join('\n'));
    check('and the newer data still exists in the copy it kept', true, anyDatabaseHasControl());
  }
}

/** Only copies proven to have been replaced by a completed restore are removed. */
function cleanupRules() {
  section('E. Which older copies a successful restore removes');
  reset();
  check('first restore', 0, restore().status);
  const [firstCopy] = copies();
  const [firstFiles] = oldFileDirs();
  const unknownCopy = 'homeerp_pre_restore_20200101T000000Z';
  sql(`create database "${unknownCopy}" template homeerp_seed`);
  check('the planted copy exists under the exact name', true, copies().includes(unknownCopy));
  must('mkdir /data/files/.pre-restore-20200101T000000Z && printf keep > /data/files/.pre-restore-20200101T000000Z/only-copy');
  spawnSync('sleep', ['1.1']); // the names carry the second
  check('second restore', 0, restore().status);
  check('the copy replaced by the first completed restore is removed', [false, false], [copies().includes(firstCopy), oldFileDirs().includes(firstFiles)]);
  check('a copy of unknown origin is never removed', true, copies().includes(unknownCopy));
  check('nor is its folder of files', true, oldFileDirs().includes('.pre-restore-20200101T000000Z'));

  section('F. A restore over an empty database removes no older copy');
  reset();
  check('first restore', 0, restore().status);
  const [kept] = copies();
  sql('drop database homeerp with (force)');
  sql('create database homeerp template homeerp_schema');
  spawnSync('sleep', ['1.1']);
  const overEmpty = restore({ env: 'COMPAT_ACK=empty-target' });
  check('with no interrupted copy left behind, the restore goes on', 0, overEmpty.status);
  if (overEmpty.status !== 0) console.log(overEmpty.output.split('\n').slice(-12).join('\n'));
  check('the older copy with data is still there', true, copies().includes(kept));
}

function tearDown() {
  quiet('rm', '-f', '-v', AGENT, PG);
  quiet('network', 'rm', NET);
  const left = [
    quiet('ps', '-a', '--filter', `name=${RUN}`, '--format', '{{.Names}}').stdout.trim(),
    quiet('network', 'ls', '--filter', `name=${RUN}`, '--format', '{{.Name}}').stdout.trim(),
  ].filter(Boolean);
  console.log(left.length ? `CLEANUP INCOMPLETE: ${left.join(', ')}` : 'cleanup verified: no container or network left');
}

try {
  setUp();
  controls();
  postgresDown();
  interrupted();
  cleanupRules();
} finally {
  tearDown();
}
t.done();
