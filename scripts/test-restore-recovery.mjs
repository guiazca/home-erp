#!/usr/bin/env node
// A live restore that fails or is cut must never claim more than it knows, nor
// delete a copy of the data it cannot prove disposable (QA-001 BKP-007, BKP-010).
// Nor may it reuse the names of another restore (BKP-021), or run at the same time
// as another operation (BKP-015).
//
//   node scripts/test-restore-recovery.mjs
//
// Needs Docker. Runs the real restore-live.sh in "direct" mode, in the
// backup-agent image, against a disposable PostgreSQL with the real migrations
// and a synthetic installation. A psql wrapper injects the faults at exact steps.
// Everything it creates is named home-erp-test-rrc* and is removed at the end.
// AGENT_IMAGE reuses an already built backup-agent image. SCRIPTS_SRC mounts
// another copy of deploy/scripts, to see these checks fail against older ones.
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
const SCRIPTS_SRC = process.env.SCRIPTS_SRC ?? path.join(ROOT, 'deploy/scripts');
const FLAG = '/data/agent/maintenance.json';
const CONTROL = 'control-written-after-the-backup';

const t = createChecker('restore recovery (disposable Docker environment)');
const { check } = t;
const section = (name) => {
  current = name;
  t.section(name);
};
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const quiet = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const sh = (script) => quiet('exec', AGENT, 'bash', '-c', script);
const must = (script) => {
  const r = sh(script);
  if (r.status !== 0) throw new Error(`agent command failed (${r.status}): ${script}\n${r.stdout}${r.stderr}`);
  return r.stdout.trim();
};
const writeInAgent = (file, content, mode = '644') => {
  const r = spawnSync('docker', ['exec', '-i', AGENT, 'bash', '-c', `cat > ${file} && chmod ${mode} ${file}`], {
    input: content,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`could not write ${file}: ${r.stderr}`);
};

/** SQL through the real client, never through the fault injector. */
const sql = (query, db = 'postgres') => {
  const r = spawnSync('docker', ['exec', '-i', AGENT, '/inject/real/psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db], {
    input: query,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`sql failed: ${query}\n${r.stderr}`);
  return r.stdout.trim();
};
const databases = () =>
  sql("select datname from pg_database where datname like 'homeerp%' and datname not in ('homeerp_seed', 'homeerp_schema') order by 1")
    .split('\n')
    .filter(Boolean);
const copies = () => databases().filter((d) => d.startsWith('homeerp_pre_restore_'));
/** A database left closed to connections still holds its data: it is reopened to be read. */
const hasControl = (db) => {
  try {
    sql(`alter database "${db}" with allow_connections true`);
    return sql(`select count(*) from core.households where name = '${CONTROL}'`, db) === '1';
  } catch {
    return false;
  }
};
const anyDatabaseHasControl = () => databases().some(hasControl);
const flagExists = () => sh(`test -f ${FLAG}`).status === 0;
const oldFileDirs = () => must('ls -1A /data/files | grep "^\\.pre-restore-" || true').split('\n').filter(Boolean);

let backupDir = '';

/**
 * Owner rule: no recovery file and no database is removed without proof that its
 * data is intact elsewhere. Checked around every run of the restore, with an
 * oracle of its own: every database that existed (by OID), every file content
 * (by SHA-256) and every folder of replaced files is still there afterwards.
 */
const inventory = () => ({
  databases: sql("select oid || ' ' || datname from pg_database where datname like 'homeerp%'").split('\n').filter(Boolean),
  contents: sh('find /data/files -type f -exec sha256sum {} +').stdout.split('\n').filter(Boolean),
  folders: oldFileDirs(),
});
const losses = [];
let current = '';
// BKP-013: a restore that was cut leaves `<db>_restore_<data>` and `.restore-staging-<data>`
// behind, and the next run removes them at start (remove_stale_restore_leftovers). That is
// the intended cleanup, not a loss, but only when the script logs that exact removal.
// Anything else that disappears is still a loss.
const LOGGED_DB = /apagada a base de um restauro que não terminou: «([^»]+)»/g;
const LOGGED_DIR = /apagada a pasta de preparação de um restauro que não terminou: «([^»]+)»/g;
function loggedRemovals(output, pattern) {
  return new Set([...output.matchAll(pattern)].map((m) => m[1]));
}
function recordLosses(before, output = '') {
  const after = inventory();
  const oids = new Set(after.databases.map((l) => l.split(' ')[0]));
  const sums = new Set(after.contents.map((l) => l.split(' ')[0]));
  const removedDbs = loggedRemovals(output, LOGGED_DB);
  const removedDirs = loggedRemovals(output, LOGGED_DIR);
  for (const line of before.databases) {
    const oid = line.split(' ')[0];
    const name = line.split(' ')[1];
    if (!oids.has(oid) && !removedDbs.has(name)) losses.push(`${current}: database ${name}`);
  }
  for (const line of before.contents) if (!sums.has(line.split(' ')[0])) losses.push(`${current}: content of ${line.split('  ')[1]}`);
  for (const folder of before.folders) {
    const base = folder.split('/').pop();
    if (!after.folders.includes(folder) && !removedDirs.has(base)) losses.push(`${current}: folder ${folder}`);
  }
}

/** The installation as it is before each case: data, a file, and a control row newer than the backup. */
function reset() {
  must(
    `rm -f /inject/fault /inject/pg-down /inject/frozen-second /inject/held /inject/release ${FLAG}; find /data/files -mindepth 1 -delete; mkdir -p /data/files/h; printf synthetic > /data/files/h/original`,
  );
  for (const db of databases()) sql(`drop database "${db}" with (force)`);
  sql('create database homeerp template homeerp_seed');
  sql(`insert into core.households (id, name, "updatedAt") values (gen_random_uuid(), '${CONTROL}', now())`, 'homeerp');
}

/** Runs the live restore; `fault` is "<action>|<text that the psql call contains>". */
function restore({ fault, env = '' } = {}) {
  must('rm -f /inject/pg-down /inject/fault /inject/cut-mkdir /inject/cut-mv');
  const before = inventory();
  if (fault) writeInAgent('/inject/fault', `${fault}\n`);
  const r = sh(
    `PATH=/inject/bin:$PATH ${env} MAINTENANCE_FILE=${FLAG} MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/restore-live.sh ${backupDir} --maintenance 2>&1`,
  );
  const injected = sh('test -f /inject/fault').status !== 0;
  must('rm -f /inject/pg-down /inject/fault');
  // This fault is someone else removing the database during the run.
  if (!fault?.startsWith('drop-target|')) recordLosses(before, r.stdout);
  return { status: r.status, output: r.stdout, injected: Boolean(fault) && injected };
}

/** As `restore`, but keeps the file-operation cut that was just armed. */
function restoreKeepingCuts() {
  const before = inventory();
  const r = sh(
    `PATH=/inject/bin:$PATH COMPAT_ACK=empty-target MAINTENANCE_FILE=${FLAG} MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/restore-live.sh ${backupDir} --maintenance 2>&1`,
  );
  must('rm -f /inject/cut-mkdir /inject/cut-mv');
  recordLosses(before, r.stdout);
  return { status: r.status, output: r.stdout };
}

/** The SQL lines a refusal prints, to be run as they are. */
function printedCommands(output) {
  return output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^(ALTER|COMMENT ON) DATABASE /.test(l));
}

function setUp() {
  if (!process.env.AGENT_IMAGE) {
    console.log(`building ${IMAGE}`);
    execFileSync('docker', ['build', '-q', '-f', 'deploy/Dockerfile.backup-agent', '-t', IMAGE, '.'], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  }
  docker('network', 'create', NET);
  docker(
    'run',
    '-d',
    '--name',
    PG,
    '--network',
    NET,
    '--tmpfs',
    '/var/lib/postgresql/data',
    '-p',
    '127.0.0.1::5432',
    '-e',
    `POSTGRES_PASSWORD=${PASSWORD}`,
    '-e',
    'POSTGRES_DB=homeerp',
    'postgres:17-bookworm',
  );
  for (let i = 0; ; i++) {
    if (quiet('exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'homeerp', '-q').status === 0) break;
    if (i > 300) throw new Error('PostgreSQL did not become ready');
    spawnSync('sleep', ['0.2']);
  }
  const port = docker('port', PG, '5432/tcp').split('\n')[0].split(':').pop();
  execFileSync('pnpm', ['--filter', '@home-erp/api', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, DATABASE_URL: `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/homeerp?schema=public` },
  });

  const owned = (dir) => ['--tmpfs', `${dir}:uid=1000,gid=1000,exec`];
  docker(
    'run',
    '-d',
    '--name',
    AGENT,
    '--network',
    NET,
    '--entrypoint',
    'sleep',
    '-v',
    `${SCRIPTS_SRC}:${SCRIPTS}:ro`,
    ...owned('/data/files'),
    ...owned('/data/agent'),
    ...owned('/backups'),
    ...owned('/inject'),
    '-e',
    'HOME_ERP_MODE=direct',
    '-e',
    `PGHOST=${PG}`,
    '-e',
    'PGUSER=postgres',
    '-e',
    `PGPASSWORD=${PASSWORD}`,
    '-e',
    'PGDATABASE=homeerp',
    '-e',
    'FILES_DIR=/data/files',
    '-e',
    'OPERATION_LOCK=/data/agent/operation.lock',
    '-e',
    'HOME_ERP_VERSION=0.4.0',
    IMAGE,
    'infinity',
  );

  must('mkdir -p /inject/bin /inject/real && ln -s "$(command -v psql)" /inject/real/psql');
  // `down`: the server stops answering from this call on. `fail`: only this call
  // fails. `cut`: the whole script is killed before this call, as by a power cut.
  writeInAgent(
    '/inject/bin/psql',
    `#!/usr/bin/env bash
if [[ -f /inject/pg-down ]]; then echo 'psql: error: connection refused (injected)' >&2; exit 2; fi
if [[ -f /inject/fault ]]; then
  IFS='|' read -r action pattern < /inject/fault
  if [[ "$*" == *"$pattern"* ]]; then
    rm -f /inject/fault
    case "$action" in
      down) touch /inject/pg-down; echo 'psql: error: connection refused (injected)' >&2; exit 2 ;;
      down-after) /inject/real/psql "$@"; touch /inject/pg-down; echo 'psql: error: connection lost (injected)' >&2; exit 2 ;;
      fail) echo 'psql: error: injected failure' >&2; exit 1 ;;
      cut) kill -9 "$PPID"; exit 1 ;;
      hold) touch /inject/held; until [[ -f /inject/release ]]; do sleep 0.1; done ;;
      drop-target) /inject/real/psql -X -q -d postgres -c 'drop database homeerp with (force)' >&2 ;;
    esac
  fi
fi
exec /inject/real/psql "$@"
`,
    '755',
  );
  // Two restores in the same second: the clock the names come from can be stopped.
  writeInAgent(
    '/inject/bin/date',
    `#!/usr/bin/env bash
if [[ -f /inject/frozen-second ]]; then
  case "$*" in
    '-u +%Y%m%dT%H%M%SZ') echo "$(cat /inject/frozen-second)Z"; exit 0 ;;
    '-u +%Y%m%dT%H%M%S') cat /inject/frozen-second; exit 0 ;;
  esac
fi
exec /bin/date "$@"
`,
    '755',
  );
  // The same power cut, at a file operation: before the folder for the replaced
  // files is created, or at the first move into it.
  writeInAgent(
    '/inject/bin/mkdir',
    `#!/usr/bin/env bash
if [[ -f /inject/cut-mkdir && "$*" == *"/.pre-restore-"* ]]; then rm -f /inject/cut-mkdir; kill -9 "$PPID"; exit 1; fi
exec /bin/mkdir "$@"
`,
    '755',
  );
  writeInAgent(
    '/inject/bin/mv',
    `#!/usr/bin/env bash
if [[ -f /inject/cut-mv && "$*" == *"/.pre-restore-"* ]]; then
  rm -f /inject/cut-mv
  # mv is run by find: both it and the script above it are cut.
  kill -9 "$(awk '/^PPid/ { print $2 }' "/proc/$PPID/status")" "$PPID"
  exit 1
fi
exec /bin/mv "$@"
`,
    '755',
  );

  sql('create database homeerp_schema template homeerp');
  sql(
    `insert into core.users (id, email, "passwordHash", "displayName", "updatedAt")
       values (gen_random_uuid(), 'dummy@example.test', 'dummy-hash', 'Dummy', now())`,
    'homeerp',
  );
  sql(`insert into core.households (id, name, "updatedAt") values (gen_random_uuid(), 'dummy-household', now())`, 'homeerp');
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
  const rolled = restore({ env: 'RESTORE_TEST_MODE=1 RESTORE_TEST_FAIL_AFTER_SWAP=1' });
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
  // 3: in doubt the block stays. Never read as «there is no database».
  check(
    'a first query that fails is not «the database does not exist»: nothing is changed',
    [3, ['homeerp'], true],
    [asked.status, databases(), hasControl('homeerp')],
  );
}

/** QA-001 BKP-007: the restore is cut between the two renames. */
function interrupted() {
  for (const [label, emptyDatabaseAppears] of [
    ['C. Cut between the renames, then run again', false],
    ['D. The same, after the stack created an empty database', true],
  ]) {
    section(label);
    reset();
    const cut = restore({ fault: `cut|${SECOND_RENAME}` });
    check('the cut happened between the renames', [true, false, 1], [cut.injected, databases().includes('homeerp'), copies().length]);
    const left = copies()[0];
    if (emptyDatabaseAppears) sql('create database homeerp template homeerp_schema');

    // The documented recovery: `recover.sh --allow-empty-target`, since the database may be missing.
    const again = restore({ env: 'COMPAT_ACK=empty-target' });
    // 3, not 1: on 1 the backup-agent says «nothing changed» and lifts the write block.
    check('running again refuses, and says nothing was changed', [3, true], [again.status, /nada foi alterado/i.test(again.output)]);
    check('it names the copy left by the interrupted restore', true, Boolean(left) && again.output.includes(left));
    check('that copy is intact, with the newer data', [true, true], [copies().includes(left), copies().includes(left) && hasControl(left)]);
    check('the write block stays', true, flagExists());

    // The printed instructions are what the owner has to go on: follow them as written.
    const commands = printedCommands(again.output);
    check('it prints the commands that put the copy back', true, commands.length >= 2);
    for (const command of commands) sql(command);
    check('following them brings the previous state back', true, databases().includes('homeerp') && hasControl('homeerp'));
    const retry = restore({ env: 'COMPAT_ACK=empty-target' });
    check('the restore then succeeds', 0, retry.status);
    if (retry.status !== 0) console.log(retry.output.split('\n').slice(-12).join('\n'));
    check('and the newer data still exists in the copy it kept', true, anyDatabaseHasControl());
  }
}

/** A completed restore removes nothing that an earlier one left behind. */
function cleanupRules() {
  section('E. A successful restore removes no older copy');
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
  check(
    'the copy replaced by the first completed restore is still there, with its files',
    [true, true],
    [copies().includes(firstCopy), oldFileDirs().includes(firstFiles)],
  );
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

/** Review findings: the mark that makes a copy disposable must never sit on the only one. */
function marksNeverMislead() {
  const comment = (db) => sql(`select coalesce(shobj_description(oid, 'pg_database'), '') from pg_database where datname = '${db}'`);

  section('G. A failure while marking does not undo, nor mislabel, a completed restore');
  reset();
  const unmarked = restore({ fault: 'fail|COMMENT ON DATABASE "homeerp_pre_restore_' });
  check('the fault was injected', true, unmarked.injected);
  check('the restore is complete: exit 0, block lifted', [0, false], [unmarked.status, flagExists()]);
  check('the database in use carries no mark', '', comment('homeerp'));
  check('the copy is not claimed to be replaced', false, /replaced by a completed restore/.test(comment(copies()[0])));

  section('H. A marked copy put back by hand, then a cut restore');
  reset();
  check('a restore', 0, restore().status);
  const [marked] = copies();
  sql('drop database homeerp with (force)');
  sql(`alter database "${marked}" rename to homeerp`);
  spawnSync('sleep', ['1.1']);
  restore({ fault: `cut|${SECOND_RENAME}` });
  const [onlyCopy] = copies();
  check(
    'the copy left by the cut is not marked as replaced',
    [true, false],
    [Boolean(onlyCopy), Boolean(onlyCopy) && /replaced by a completed restore/.test(comment(onlyCopy))],
  );
  const again = restore({ env: 'COMPAT_ACK=empty-target' });
  check('so running again refuses', 3, again.status);

  section('I. The only copy of a file is never marked as disposable');
  for (const [label, prepare] of [
    [
      'over an empty database',
      () => {
        sql('drop database homeerp with (force)');
        sql('create database homeerp template homeerp_schema');
      },
    ],
    ['with the database missing', () => sql('drop database homeerp with (force)')],
  ]) {
    reset();
    must('printf newer > /data/files/h/newer-than-the-backup');
    prepare();
    check(`${label}: first restore`, 0, restore({ env: 'COMPAT_ACK=empty-target' }).status);
    spawnSync('sleep', ['1.1']);
    check(`${label}: a second restore`, 0, restore().status);
    check(`${label}: the newer original still exists`, true, sh('find /data/files -name newer-than-the-backup | grep -q .').status === 0);
  }

  section('J. The database disappears while the restore is preparing');
  // Dropped by someone else: before the compatibility check, and after it.
  for (const [label, pattern] of [
    ['early', '-d homeerp_restore_'],
    ['late', 'UPDATE core.sessions'],
  ]) {
    reset();
    const gone = restore({ fault: `drop-target|${pattern}` });
    check(`${label}: the fault was injected`, true, gone.injected);
    check(`${label}: it stops as uncertain and keeps the block`, [3, true], [gone.status, flagExists()]);
    check(`${label}: it never says the previous state was put back`, false, /estado anterior reposto/.test(gone.output));
  }

  section('K. The host recovery stops before its safety backup, whatever options it was given');
  reset();
  restore({ fault: `cut|${SECOND_RENAME}` });
  must(`rm -f ${FLAG}`);
  const before = must('ls -1 /backups').split('\n').length;
  const full = sh(`MAINTENANCE_FILE=${FLAG} MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/restore-full.sh ${backupDir} 2>&1`);
  check('restore-full stops as uncertain, with the commands', [3, true], [full.status, /ALTER DATABASE/.test(full.stdout)]);
  check('it blocks writes, even if nothing had blocked them', true, flagExists());
  check('no backup of the broken state was added', before, must('ls -1 /backups').split('\n').length);
}

const hostRecovery = (options = '') =>
  sh(`PATH=/inject/bin:$PATH MAINTENANCE_FILE=${FLAG} MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/restore-full.sh ${backupDir} ${options} 2>&1`);
const newerOriginalExists = () => sh('find /data/files -name newer-than-the-backup | grep -q .').status === 0;

/** QA of this change: the paths a repeated recovery really takes. */
function repeatedRecovery() {
  section('L. A cut before the first rename leaves the database closed: the plain host recovery works');
  reset();
  sql(`update core.users set "passwordHash" = 'current-dummy-hash'`, 'homeerp');
  const cut = restore({ fault: `cut|${FIRST_RENAME}` });
  check(
    'the cut left the database closed and no copy',
    [true, 'f', 0],
    [cut.injected, sql("select datallowconn from pg_database where datname = 'homeerp'"), copies().length],
  );
  const sets = must('ls -1 /backups').split('\n').length;
  const full = hostRecovery();
  check('it succeeds with no option, so no safety step is skipped', 0, full.status);
  if (full.status !== 0) console.log(full.stdout.split('\n').slice(-12).join('\n'));
  check('it made its safety backup', sets + 1, must('ls -1 /backups').split('\n').length);
  const passwordHash = () => {
    try {
      return sql('select "passwordHash" from core.users', 'homeerp');
    } catch {
      return 'unreadable';
    }
  };
  check('the access of the state being replaced is kept (D12)', 'current-dummy-hash', passwordHash());
  check('and the newer data is in the copy it kept', true, anyDatabaseHasControl());

  section('M. A cut after both renames: repeating keeps the newer data and its files, and says so');
  reset();
  must('printf newer > /data/files/h/newer-than-the-backup');
  const late = restore({ fault: `cut|${REOPEN}` });
  const [pending] = copies();
  check('the cut happened after both renames', [true, true, 1], [late.injected, databases().includes('homeerp'), copies().length]);
  for (const round of ['first', 'second']) {
    spawnSync('sleep', ['1.1']);
    const r = restore();
    check(`${round} repeat: succeeds`, 0, r.status);
    check(
      `${round} repeat: warns and names the copy that was never finished`,
      true,
      Boolean(pending) && /AVISO/.test(r.output) && r.output.includes(pending),
    );
  }
  check('that copy is intact', true, Boolean(pending) && copies().includes(pending) && hasControl(pending));
  check('the newer original still exists', true, newerOriginalExists());
  // The owner looks at it and sets it aside.
  sql(`alter database "${pending}" rename to homeerp_guardada`);
  for (const _ of [1, 2]) {
    spawnSync('sleep', ['1.1']);
    restore();
  }
  check('what was replaced while it was pending is still never removed', true, newerOriginalExists());

  section('N. After an upgrade, the refusal never proposes an older copy over a newer one');
  reset();
  const old = 'homeerp_pre_restore_20200101T000000Z';
  sql(`create database "${old}" template homeerp_seed`);
  check('a restore', 0, restore().status);
  spawnSync('sleep', ['1.1']);
  check('another', 0, restore().status);
  const newest = copies().sort().at(-1);
  sql('drop database homeerp with (force)');
  sql('create database homeerp template homeerp_schema');
  const refused = restore();
  const proposed = printedCommands(refused.output);
  check('it refuses and keeps the block', [3, true], [refused.status, flagExists()]);
  check('it lists every copy', true, refused.output.includes(old) && refused.output.includes(newest));
  check(
    'the commands put back the newest one',
    [true, false],
    [proposed.some((l) => l.includes(newest)), proposed.some((l) => l.includes(old))],
  );
  check(
    'and it does not claim that a restore was left unfinished',
    false,
    /posta de lado por um restauro que não terminou/.test(refused.output),
  );
}

/** Second review: «unfinished» has to be recorded even when no copy can carry it. */
function interruptedWithoutCopy() {
  section('O. A restore over a missing database is interrupted: what is left of the files is never removed');
  const cases = [
    [
      'the server is lost right after the new database takes the name',
      () => restore({ env: 'COMPAT_ACK=empty-target', fault: `down-after|${SECOND_RENAME}` }),
    ],
    [
      'cut before the folder for the replaced files exists',
      () => {
        must('touch /inject/cut-mkdir');
        return restoreKeepingCuts();
      },
    ],
    [
      'cut at the first file move',
      () => {
        must('touch /inject/cut-mv');
        return restoreKeepingCuts();
      },
    ],
  ];
  for (const [label, interrupt] of cases) {
    reset();
    sql('drop database homeerp with (force)');
    must('printf newer > /data/files/h/newer-than-the-backup');
    const cut = interrupt();
    check(`${label}: it was interrupted after the swap`, [true, true], [cut.status !== 0, databases().includes('homeerp')]);
    spawnSync('sleep', ['1.1']);
    const repeat = restore();
    check(`${label}: the repeat succeeds and warns`, [0, true], [repeat.status, /AVISO/.test(repeat.output)]);
    spawnSync('sleep', ['1.1']);
    check(`${label}: one more restore succeeds`, 0, restore().status);
    check(`${label}: the newer original still exists`, true, newerOriginalExists());
  }

  section('P. A cut at the first file move, with a database in place');
  reset();
  must('printf newer > /data/files/h/newer-than-the-backup');
  must('touch /inject/cut-mv');
  const cut = restoreKeepingCuts();
  const [pending] = copies();
  check('it was cut after both renames', [true, 1], [cut.status !== 0, copies().length]);
  for (const _ of [1, 2]) {
    spawnSync('sleep', ['1.1']);
    check('a repeat succeeds', 0, restore().status);
  }
  check('the copy with the newer data is intact', true, Boolean(pending) && copies().includes(pending) && hasControl(pending));
  check('the newer original still exists', true, newerOriginalExists());

  section('Q. An unfinished copy older than others is not offered as the one to put back');
  sql('drop database homeerp with (force)');
  sql('create database homeerp template homeerp_schema');
  const refused = restore();
  const commands = printedCommands(refused.output);
  check('it refuses, with commands to complete', [3, true], [refused.status, commands.length >= 2]);
  check(
    'no command names a copy: the owner has to choose',
    [false, true],
    [commands.some((l) => /_pre_restore_\d/.test(l)), commands.some((l) => l.includes('<cópia escolhida>'))],
  );
  check(
    'it still lists them all',
    true,
    copies().every((c) => refused.output.includes(c)),
  );
}

/** Second QA: putting a copy back must not leave its files disposable. */
function puttingBack() {
  for (const [label, wanted] of [
    ['following every printed command', () => true],
    ['running only the renames, as someone might', (line) => line.startsWith('ALTER DATABASE ')],
  ]) {
    section(`R. A copy replaced by a completed restore is put back, ${label}: its files stay`);
    reset();
    sql(`create database "homeerp_pre_restore_20200101T000000Z" template homeerp_seed`);
    check('a restore', 0, restore().status);
    // Work done after it: a row and a file that no backup has.
    sql(`insert into core.households (id, name, "updatedAt") values (gen_random_uuid(), '${CONTROL}', now())`, 'homeerp');
    must('printf newer > /data/files/h/newer-than-the-backup');
    spawnSync('sleep', ['1.1']);
    check('another, which moves them aside', 0, restore().status);
    sql('drop database homeerp with (force)');
    sql('create database homeerp template homeerp_schema');
    spawnSync('sleep', ['1.1']);
    const refused = restore();
    check('it refuses', 3, refused.status);
    for (const command of printedCommands(refused.output).filter(wanted)) sql(command);
    check('the previous state is back', true, hasControl('homeerp'));
    for (const round of ['the repeat', 'one more restore']) {
      spawnSync('sleep', ['1.1']);
      check(`${round} succeeds`, 0, restore().status);
      check(`after ${round} the newer original still exists`, true, newerOriginalExists());
    }
    if (wanted('COMMENT ON DATABASE')) check('and so does the newer data, in a database', true, anyDatabaseHasControl());
  }

  section('S. Two cuts in a row: no copy is chosen for the owner');
  reset();
  restore({ fault: `cut|${REOPEN}` });
  spawnSync('sleep', ['1.1']);
  const second = restore({ fault: `cut|${FINAL_CHECK}` });
  check('two copies of unfinished restores', [true, 2], [second.injected, copies().length]);
  sql('drop database homeerp with (force)');
  sql('create database homeerp template homeerp_schema');
  const refused = restore();
  const commands = printedCommands(refused.output);
  check('it refuses', 3, refused.status);
  check(
    'no command names a copy',
    [false, true],
    [commands.some((l) => /_pre_restore_\d/.test(l)), commands.some((l) => l.includes('<cópia escolhida>'))],
  );
}

/** The residual file-loss cases listed on the pull request, each with later restores. */
function residualLosses() {
  const later = (times) => {
    for (let i = 0; i < times; i++) {
      spawnSync('sleep', ['1.1']);
      check(`later restore ${i + 1} succeeds`, 0, restore({ env: 'COMPAT_ACK=empty-target' }).status);
    }
  };
  const workAfterTheBackup = () => {
    sql(`insert into core.households (id, name, "updatedAt") values (gen_random_uuid(), '${CONTROL}', now())`, 'homeerp');
    must('printf newer > /data/files/h/newer-than-the-backup');
  };
  const stillThere = () => {
    check('the newer original still exists', true, newerOriginalExists());
    check('and so does the newer data, in a database', true, anyDatabaseHasControl());
  };

  section('U1. A replaced copy the owner declined to put back survives later restores');
  reset();
  check('a restore', 0, restore().status);
  workAfterTheBackup();
  spawnSync('sleep', ['1.1']);
  check('another, which moves them aside', 0, restore().status);
  sql('drop database homeerp with (force)');
  sql('create database homeerp template homeerp_schema');
  later(3);
  stillThere();

  section('U2. A copy put back with the renames only, then several restores');
  reset();
  check('a restore', 0, restore().status);
  workAfterTheBackup();
  spawnSync('sleep', ['1.1']);
  check('another, which moves them aside', 0, restore().status);
  const wanted = copies().sort().at(-1);
  sql('drop database homeerp with (force)');
  sql(`alter database "${wanted}" rename to homeerp`);
  later(4);
  stillThere();

  section('U3. A restore the previous version left half done, with files it had not moved');
  reset();
  // The database from reset() already has the control row.
  must('printf newer > /data/files/h/newer-than-the-backup');
  // No mark: the previous version did not write any.
  sql('alter database homeerp rename to "homeerp_pre_restore_20200101T000000Z"');
  sql('create database homeerp template homeerp_seed');
  later(3);
  stillThere();

  section('U4. An empty instance where someone registered, over the files of a lost installation');
  reset();
  must('printf newer > /data/files/h/newer-than-the-backup');
  sql('drop database homeerp with (force)');
  sql('create database homeerp template homeerp_seed');
  later(3);
  check('the newer original still exists', true, newerOriginalExists());

  section('V. No run of the restore, in any case above, removed anything that existed before it');
  check('nothing was lost', [], losses);
}

/** BKP-021: the names of a restore carry the second, and two restores can fall in the same one. */
function sameSecond() {
  const second = '20261128T150000';
  const taken = `homeerp_pre_restore_${second}Z`;
  const next = `homeerp_pre_restore_${second}Z-1`;

  section('W1. Two restores in the same second keep one copy each');
  reset();
  must(`printf ${second} > /inject/frozen-second`);
  check('first restore', 0, restore().status);
  check('its copy carries the stopped second, with the newer data', [[taken], true], [copies(), hasControl(taken)]);
  check('second restore', 0, restore().status);
  check('the second one took another name', [taken, next], copies());
  check('the copy of the first one still has the newer data', true, hasControl(taken));
  check('and so do the folders of replaced files', [`.pre-restore-${second}Z`, `.pre-restore-${second}Z-1`], oldFileDirs().sort());

  // Each name on its own: any one of the four has to be enough to choose another.
  for (const [label, plant] of [
    ['the copy of the previous database', () => sql(`create database "${taken}" template homeerp_seed`)],
    ['the database being prepared', () => sql(`create database "homeerp_restore_${second}Z" template homeerp_schema`)],
    ['the folder of replaced files', () => must(`mkdir /data/files/.pre-restore-${second}Z`)],
    ['the folder of files being prepared', () => must(`mkdir /data/files/.restore-staging-${second}Z`)],
  ]) {
    section(`W2. The name is taken only by ${label}`);
    reset();
    must(`printf ${second} > /inject/frozen-second`);
    plant();
    check('the restore succeeds', 0, restore().status);
    check('under another name, with the newer data in its copy', [true, true], [copies().includes(next), hasControl(next)]);
  }
}

/** BKP-015: the interface runs restore-live.sh, and recover.sh runs restore-full.sh in the same volume. */
function oneAtATime() {
  const command = (script) => `PATH=/inject/bin:$PATH MAINTENANCE_FILE=${FLAG} MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/${script}`;
  const live = `restore-live.sh ${backupDir} --maintenance`;
  const full = `restore-full.sh ${backupDir}`;
  const waitFor = (file) => {
    for (let i = 0; sh(`test -f ${file}`).status !== 0; i++) {
      if (i > 300) throw new Error(`${file} did not appear`);
      spawnSync('sleep', ['0.2']);
    }
  };

  for (const [label, first, others] of [
    ['X1. While the interface restores', live, { 'recover.sh': full, 'another restore': live, 'a backup': 'backup.sh' }],
    ['X2. While recover.sh restores', full, { 'the interface': live, 'another recover.sh': full }],
  ]) {
    section(label);
    reset();
    must('rm -f /data/agent/first.*');
    // Held in the middle of the work: the new database exists and the swap has not started.
    writeInAgent('/inject/fault', 'hold|COMMENT ON DATABASE "homeerp_restore_\n');
    docker('exec', '-d', AGENT, 'bash', '-c', `${command(first)} > /data/agent/first.log 2>&1; echo $? > /data/agent/first.rc`);
    waitFor('/inject/held');
    const before = [databases(), flagExists(), must('ls -1A /backups')];
    for (const [name, script] of Object.entries(others)) {
      const r = sh(`BACKUP_DIR=/backups ${command(script)} 2>&1`);
      check(`${name} is refused with 75`, [75, true], [r.status, /já existe outra operação/.test(r.stdout)]);
    }
    check('the refused ones changed nothing, the write block included', before, [databases(), flagExists(), must('ls -1A /backups')]);
    must('touch /inject/release');
    waitFor('/data/agent/first.rc');
    const status = must('cat /data/agent/first.rc');
    check('the first one finishes normally', '0', status);
    if (status !== '0') console.log(must('tail -15 /data/agent/first.log'));
    check('and the lock is free again', 0, restore().status);
  }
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
  marksNeverMislead();
  repeatedRecovery();
  interruptedWithoutCopy();
  puttingBack();
  sameSecond();
  oneAtATime();
  // Last: it ends with the losses recorded in every section.
  residualLosses();
} finally {
  tearDown();
}
t.done();
