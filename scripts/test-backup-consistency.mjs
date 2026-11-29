#!/usr/bin/env node
// A backup reported as successful must be restorable (QA-001 BKP-001, BKP-002 and
// the originals half of BKP-003).
//
//   node scripts/test-backup-consistency.mjs
//
// Needs Docker. Runs the real backup.sh in "direct" mode, as the backup-agent
// does, against a disposable PostgreSQL with the real migrations and synthetic
// data only. Writes and imports are injected at fixed points of the backup, so
// the races do not depend on timing. The oracle is the product's own isolated
// restore rehearsal. Everything it creates is named home-erp-test-bkc* and is
// removed at the end. AGENT_IMAGE reuses an already built backup-agent image.
// SCRIPTS_SRC mounts another copy of deploy/scripts, to see checks fail on it.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecker } from './lib/client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = `home-erp-test-bkc${process.pid}`;
const NET = `${RUN}-net`;
const PG = `${RUN}-pg`;
const AGENT = `${RUN}-agent`;
const IMAGE = process.env.AGENT_IMAGE ?? 'home-erp-test-bkc-agent:local';
const PASSWORD = 'synthetic-consistency-only';
const HOUSEHOLD = '00000000-0000-7000-8000-000000000001';
const SCRIPTS = '/opt/home-erp/scripts';

const t = createChecker('backup consistency (disposable Docker environment)');
const { check, section } = t;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const quiet = (...args) => spawnSync('docker', args, { encoding: 'utf8' });

const sh = (script) => quiet('exec', AGENT, 'bash', '-c', script);
const must = (script) => {
  const r = sh(script);
  if (r.status !== 0) throw new Error(`agent command failed (${r.status}): ${script}\n${r.stdout}${r.stderr}`);
  return r.stdout.trim();
};
const sql = (query) => must(`psql -X -q -At -v ON_ERROR_STOP=1 -c ${JSON.stringify(query).replace(/\$/g, '\\$')}`);

const writeInAgent = (file, content, mode = '644') => {
  const r = spawnSync('docker', ['exec', '-i', AGENT, 'bash', '-c', `cat > ${file} && chmod ${mode} ${file}`], { input: content, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`could not write ${file}: ${r.stderr}`);
};

const sets = () => must('ls -1A /backups').split('\n').filter(Boolean).sort();
const fileCount = () => Number(sql('select count(*) from file_objects'));

/** Runs backup.sh with the fault-injecting wrappers first on PATH. */
const backup = (flags = [], args = '', env = '') => {
  must('rm -f /inject/flags/*');
  for (const flag of flags) must(`touch /inject/flags/${flag}`);
  const r = sh(`PATH=/inject/bin:$PATH BACKUP_DIR=/backups ${env} ${SCRIPTS}/backup.sh ${args} 2>&1`);
  must('rm -f /inject/flags/*');
  const name = /^RESULT name=(\S+)/m.exec(r.stdout)?.[1] ?? null;
  return { status: r.status, name, log: r.stdout };
};

const rehearse = (name) => {
  const r = sh(`${SCRIPTS}/restore-isolated.sh /backups/${name} 2>&1`);
  return { ok: r.status === 0, log: r.stdout };
};

/** A successful backup must also pass the rehearsal. */
const checkRestorable = (label, result) => {
  check(`${label}: backup succeeds`, 0, result.status);
  if (result.status !== 0) { console.log(result.log.split('\n').slice(-12).join('\n')); return; }
  const rehearsal = rehearse(result.name);
  check(`${label}: the successful backup restores in the rehearsal`, true, rehearsal.ok);
  if (!rehearsal.ok) console.log(rehearsal.log.split('\n').slice(-12).join('\n'));
};

/** A backup that cannot be restorable must fail and leave the destination as it was. */
const checkRefused = (label, before, result) => {
  check(`${label}: backup fails`, true, result.status !== 0);
  check(`${label}: no new or partial set is left`, before, sets());
};

const leftoverSessions = () =>
  Number(sql("select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'"));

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
  const url = `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/homeerp?schema=public`;
  execFileSync('pnpm', ['--filter', '@home-erp/api', 'exec', 'prisma', 'migrate', 'deploy'], { cwd: ROOT, env: { ...process.env, DATABASE_URL: url }, stdio: ['ignore', 'ignore', 'inherit'] });

  // The scripts under test are mounted from this working tree.
  const owned = (dir) => ['--tmpfs', `${dir}:uid=1000,gid=1000,exec`];
  docker('run', '-d', '--name', AGENT, '--network', NET, '--entrypoint', 'sleep',
    '-v', `${process.env.SCRIPTS_SRC ?? path.join(ROOT, 'deploy/scripts')}:${SCRIPTS}:ro`,
    ...owned('/data/files'), ...owned('/data/agent'), ...owned('/backups'), ...owned('/inject'),
    '-e', 'HOME_ERP_MODE=direct', '-e', `PGHOST=${PG}`, '-e', 'PGUSER=postgres', '-e', `PGPASSWORD=${PASSWORD}`, '-e', 'PGDATABASE=homeerp',
    '-e', 'FILES_DIR=/data/files', '-e', 'OPERATION_LOCK=/data/agent/operation.lock', '-e', 'HOME_ERP_VERSION=0.4.0',
    IMAGE, 'infinity');

  must('mkdir -p /inject/bin /inject/flags');
  const realPgDump = must('command -v pg_dump');
  const realTar = must('command -v tar');

  // One synthetic import: the stored original, its file_objects row, and one more
  // household so that the reference counts change as well.
  writeInAgent('/inject/add-import.sh', `#!/usr/bin/env bash
set -euo pipefail
key="$(cat /proc/sys/kernel/random/uuid)"
mkdir -p "$FILES_DIR/${HOUSEHOLD}"
printf 'synthetic;statement;%s\\n' "$key" > "$FILES_DIR/${HOUSEHOLD}/$key"
sum="$(sha256sum "$FILES_DIR/${HOUSEHOLD}/$key" | cut -d' ' -f1)"
size="$(wc -c < "$FILES_DIR/${HOUSEHOLD}/$key" | tr -d ' ')"
psql -X -q -v ON_ERROR_STOP=1 <<SQL
begin;
insert into file_objects (id, "householdId", "storageKey", "originalName", "mimeDeclared", "sizeBytes", sha256)
  values (gen_random_uuid(), '${HOUSEHOLD}', '$key', 'synthetic.csv', 'text/csv', $size, '$sum');
insert into households (id, name, "updatedAt") values (gen_random_uuid(), 'synthetic-$key', now());
commit;
SQL
`, '755');

  writeInAgent('/inject/bin/pg_dump', `#!/usr/bin/env bash
if [[ -f /inject/flags/fail-dump ]]; then echo 'injected pg_dump failure' >&2; exit 1; fi
if [[ -f /inject/flags/before-dump ]]; then /inject/add-import.sh >&2; fi
${realPgDump} "$@"; status=$?
if [[ -f /inject/flags/after-dump ]]; then /inject/add-import.sh >&2; fi
exit $status
`, '755');

  writeInAgent('/inject/bin/tar', `#!/usr/bin/env bash
if [[ "$1" == czf && -f /inject/flags/during-pack ]]; then
  # One import while tar is reading the directory it will land in.
  rm -f /inject/imported-during-pack
  exec ${realTar} czf "$2" --checkpoint=1 \\
    --checkpoint-action=exec='[ -f /inject/imported-during-pack ] || { /inject/add-import.sh >&2 && touch /inject/imported-during-pack; }' "\${@:3}"
fi
${realTar} "$@"; status=$?
# A real error from tar (2 and above), as opposed to "something changed".
if [[ "$1" == czf && -f /inject/flags/tar-fatal ]]; then echo 'injected fatal tar error' >&2; exit 2; fi
if [[ "$1" == czf && -f /inject/flags/after-pack ]]; then /inject/add-import.sh >&2; fi
exit $status
`, '755');

  sql(`insert into households (id, name, "updatedAt") values ('${HOUSEHOLD}', 'synthetic', now())`);
  for (let i = 0; i < 3; i++) must('/inject/add-import.sh');
  // Enough bytes for tar to reach several checkpoints while it reads the directory.
  must(`for i in 1 2 3 4; do head -c 262144 /dev/urandom > /data/files/${HOUSEHOLD}/filler-$i; done`);
}

function scenarios() {
  section('A. Control: no concurrent activity');
  checkRestorable('control', backup());

  section('B. BKP-001: a write lands right after the dump');
  checkRestorable('write after dump', backup(['after-dump']));

  section('C. BKP-002: an import lands right after the originals are archived');
  checkRestorable('import after archive', backup(['after-pack']));

  section('D. Both injections in the same backup');
  checkRestorable('both', backup(['after-dump', 'after-pack']));

  section('D2. A write and an import between the snapshot and the dump');
  const beforeGap = fileCount();
  const gap = backup(['before-dump']);
  check('the injection really happened', beforeGap + 1, fileCount());
  checkRestorable('between snapshot and dump', gap);

  section('D3. An import while the originals are being archived');
  const during = backup(['during-pack']);
  check('the import happened while archiving', 0, sh('test -f /inject/imported-during-pack').status);
  // Without this the case could pass although tar never reported a change.
  check('tar reported that something changed', true, /ficheiros mudaram durante o arquivo/.test(during.log));
  checkRestorable('import during archive', during);

  section('D3b. A real tar error still fails the backup');
  const beforeFatal = sets();
  checkRefused('tar exits with 2', beforeFatal, backup(['tar-fatal']));

  section('D4. A row the originals check cannot parse is never skipped');
  sql(`insert into file_objects (id, "householdId", "storageKey", "originalName", "mimeDeclared", "sizeBytes", sha256) values (gen_random_uuid(), '${HOUSEHOLD}', 'has space', 'synthetic.csv', 'text/csv', 1, 'abc')`);
  const beforeOdd = sets();
  checkRefused('unreadable row without a file', beforeOdd, backup());
  sql(`delete from file_objects where "storageKey" = 'has space'`);

  section('E. BKP-003: a stored original was altered');
  const victim = sql('select "householdId" || chr(47) || "storageKey" from file_objects order by "storageKey" limit 1');
  must(`cp /data/files/${victim} /inject/original && printf 'altered' >> /data/files/${victim}`);
  let before = sets();
  checkRefused('altered original', before, backup());

  section('F. BKP-003: a stored original is missing');
  must(`rm /data/files/${victim}`);
  before = sets();
  checkRefused('missing original', before, backup());
  // The safety backup taken before a restore must not block that restore, which may
  // be the way to get the original back. It keeps what exists and says so.
  const safety = backup([], '--label prerestore');
  check('safety backup with a missing original: succeeds', 0, safety.status);
  check('safety backup: the log says it is incomplete', true, /INCOMPLETO/.test(safety.log));
  check('safety backup: the set is marked', '1', safety.name ? /originals_damaged=(\d+)/.exec(must(`cat /backups/${safety.name}/INFO.txt`))?.[1] : null);
  check('safety backup: the rehearsal still refuses it', false, safety.name ? rehearse(safety.name).ok : null);

  must(`cp /inject/original /data/files/${victim}`);
  const restored = backup();
  checkRestorable('after putting the original back', restored);
  check('a complete set carries no damage mark', false, /originals_damaged/.test(restored.name ? must(`cat /backups/${restored.name}/INFO.txt`) : 'originals_damaged'));

  section('G. A file on disk without a database row is harmless');
  must(`printf 'orphan' > /data/files/${HOUSEHOLD}/orphan-without-row`);
  checkRestorable('orphan file', backup());

  section('H. A failed dump leaves no set and no open database session');
  before = sets();
  checkRefused('failed dump', before, backup(['fail-dump']));
  check('no database session left behind', 0, leftoverSessions());

  section('I. Continuous writes and imports, each backup rehearsed');
  writeInAgent('/inject/loop.sh', '#!/usr/bin/env bash\nwhile [[ -f /inject/loop-on ]]; do /inject/add-import.sh; sleep 0.02; done\ntouch /inject/loop-done\n', '755');
  must('rm -f /inject/loop-done && touch /inject/loop-on');
  docker('exec', '-d', AGENT, '/inject/loop.sh');
  const rows = [fileCount()];
  const rounds = Number(process.env.ROUNDS ?? 8);
  try {
    for (let i = 1; i <= rounds; i++) {
      // Two sets cannot share a timestamp name; backup.sh waits for the next second.
      checkRestorable(`continuous writes, round ${i}`, backup());
      rows.push(fileCount());
    }
  } finally {
    must('rm -f /inject/loop-on; for _ in $(seq 1 100); do [[ -f /inject/loop-done ]] && break; sleep 0.1; done; test -f /inject/loop-done');
  }
  check('imports really happened during every round', true, rows.every((n, i) => i === 0 || n > rows[i - 1]));
  check('no database session left behind', 0, leftoverSessions());
}

/** QA-001 BKP-003 and BKP-006, with the real backup.sh --prune. */
function retention() {
  section('J. Retention never destroys the last way back');
  must('find /backups -mindepth 1 -maxdepth 1 -exec rm -rf {} +');
  // An installation has users; only its sets take part in retention.
  sql(`insert into users (id, email, "passwordHash", "displayName", "updatedAt") values (gen_random_uuid(), 'retention@example.test', 'dummy-hash', 'Dummy', now())`);
  const proven = backup();
  check('first set rehearsed', true, rehearse(proven.name).ok);
  const marked = (name) => sh(`test -f /backups/${name}/REHEARSED`).status === 0;
  check('a successful rehearsal marks the set', true, marked(proven.name));

  const older = backup();
  // A failing rehearsal must clear an earlier mark.
  const broken = backup();
  check('second rehearsal succeeds', true, rehearse(broken.name).ok);
  must(`cd /backups/${broken.name} && echo 'users 999' > counts.txt && sum=$(sha256sum counts.txt | cut -d' ' -f1) && sed -i "s/^[0-9a-f]*  counts.txt$/$sum  counts.txt/" SHA256SUMS`);
  check('the altered set fails its rehearsal', false, rehearse(broken.name).ok);
  check('a failing rehearsal removes the mark', false, marked(broken.name));
  const recent = backup();

  // Folders that must be neither counted nor deleted.
  const future = ['home-erp-20990101T000000Z', 'home-erp-20990102T000000Z'];
  for (const name of future) must(`cp -r /backups/${recent.name} /backups/${name}`);
  const incomplete = 'home-erp-20200101T000000Z';
  must(`mkdir /backups/${incomplete} && cp /backups/${recent.name}/INFO.txt /backups/${incomplete}/`);

  const latest = backup([], '--prune', 'KEEP_LAST=2');
  check('the backup with retention succeeds', 0, latest.status);
  check(
    'kept: the new set, the one before it, the rehearsed one and what retention does not understand',
    [...future, incomplete, proven.name, recent.name, latest.name].sort(),
    sets(),
  );
  check('the older unrehearsed sets are gone', [false, false], [older.name, broken.name].map((n) => sets().includes(n)));
  checkRestorable('after retention', latest);

  section('J3. The database loses every user and the schedule goes on');
  // The rehearsal above moved the protection to a newer set: let retention settle,
  // so that anything deleted from here on is due to the backups with no users.
  check('a last backup with users', 0, backup([], '--prune', 'KEEP_LAST=2').status);
  const goodSets = sets();
  sql(`delete from users where email = 'retention@example.test'`);
  const blank = [backup([], '--prune', 'KEEP_LAST=2'), backup([], '--prune', 'KEEP_LAST=2'), backup([], '--prune', 'KEEP_LAST=2')];
  check('those backups still succeed', [0, 0, 0], blank.map((b) => b.status));
  check('no set that had users was deleted', [], goodSets.filter((name) => !sets().includes(name)));
  check('a rehearsal of one of them succeeds', true, rehearse(blank[2].name).ok);
  backup([], '--prune', 'KEEP_LAST=2');
  check('even after it, no set that had users was deleted', [], goodSets.filter((name) => !sets().includes(name)));
}

/**
 * The real restore-full.sh (what recover.sh runs), with the rehearsal and the
 * live restore replaced: the stub rehearsal starts the backup a schedule would
 * start at that moment.
 */
function recoveryLock() {
  section('K. A recovery holds the operation lock, and repeats a damaged safety backup warning');
  must('find /backups -mindepth 1 -maxdepth 1 -exec rm -rf {} +');
  const chosen = backup();
  const stubs = '/inject/recovery/scripts';
  must(`mkdir -p ${stubs} && cp ${SCRIPTS}/{lib.sh,restore-full.sh,backup.sh,verify-backup.sh} ${stubs}/`);
  writeInAgent(`${stubs}/restore-isolated.sh`, `#!/usr/bin/env bash
env -u HOME_ERP_LOCK_HELD BACKUP_DIR=/backups KEEP_LAST=1 ${SCRIPTS}/backup.sh --prune > /inject/other.log 2>&1
echo $? > /inject/other.rc
`, '755');
  writeInAgent(`${stubs}/restore-live.sh`, `#!/usr/bin/env bash
echo '[stub] live restore'
if [[ -n "\${STUB_WAIT:-}" ]]; then
  trap 'echo rollback > /inject/signal; exit 2' TERM
  touch /inject/ready
  sleep 30 & wait
fi
# The real script prints it last (covered by rehearsal-scripts.spec.ts).
[[ -z "\${HOME_ERP_SAFETY_WARNING:-}" ]] || echo "$HOME_ERP_SAFETY_WARNING"
exit \${STUB_LIVE_RC:-0}
`, '755');
  const recover = (env = '') => sh(`${env} ${stubs}/restore-full.sh /backups/${chosen.name} 2>&1`);

  const before = sets();
  const clean = recover();
  check('the recovery runs to the end, its own safety backup included', 0, clean.status);
  check('a backup that fires during the rehearsal is refused by the lock', '75', must('cat /inject/other.rc'));
  const added = sets().filter((n) => !before.includes(n));
  check('the chosen set is still there and only the safety backup was added', [true, 1, true], [sets().includes(chosen.name), added.length, added[0]?.startsWith('home-erp-prerestore-') ?? false]);
  check('control: an undamaged safety backup gets no warning', false, /INCOMPLETO/.test(clean.stdout));
  check('the lock is free after the recovery', 0, backup().status);

  const victim = sql('select "householdId" || chr(47) || "storageKey" from file_objects order by "storageKey" limit 1');
  must(`cp /data/files/${victim} /inject/original && printf 'altered' >> /data/files/${victim}`);
  const damaged = recover('STUB_LIVE_RC=2');
  // A signal sent to the recovery must reach the live restore, whose trap rolls back.
  must('rm -f /inject/signal /inject/ready');
  const stopped = sh(`STUB_WAIT=1 ${stubs}/restore-full.sh /backups/${chosen.name} >/dev/null 2>&1 & pid=$!
    for _ in $(seq 1 300); do [[ -f /inject/ready ]] && break; sleep 0.1; done
    kill -TERM $pid; wait $pid; echo "rc=$? signal=$(cat /inject/signal 2>/dev/null)"`);
  check('SIGTERM reaches the live restore when the safety backup is damaged', 'rc=2 signal=rollback', stopped.stdout.trim());
  must(`cp /inject/original /data/files/${victim}`);
  check('the exit code of the live restore is preserved', 2, damaged.status);
  check(
    'the last line repeats that the safety backup cannot be restored',
    true,
    /AVISO: o backup de segurança home-erp-prerestore-\S+ está INCOMPLETO .*NÃO pode ser restaurado/.test(damaged.stdout.trim().split('\n').at(-1)),
  );
}

/** BKP-010 (startup): the mark of the installation belongs to it, not to a backup. */
function installationMark() {
  section('J2. The mark of the installation is never archived, replaced or removed by a restore');
  const mark = '/data/files/.home-erp-installation';
  must('find /backups -mindepth 1 -maxdepth 1 -exec rm -rf {} +');
  must(`printf live > ${mark}`);
  const made = backup();
  check('the backup succeeds', 0, made.status);
  check('its archive does not carry the mark', '', sh(`tar tzf /backups/${made.name}/files.tar.gz | grep installation || true`).stdout.trim());

  // A set made by an earlier version, which did archive it.
  must(`rm -rf /tmp/crafted && mkdir -p /tmp/crafted && cd /tmp/crafted && tar xzf /backups/${made.name}/files.tar.gz
    printf from-the-archive > .home-erp-installation && tar czf /backups/${made.name}/files.tar.gz .
    cd /backups/${made.name} && for f in $(cut -c67- SHA256SUMS); do sha256sum "$f"; done > SHA256SUMS.new && mv SHA256SUMS.new SHA256SUMS`);
  const restored = (env = '') => sh(`MAINTENANCE_SETTLE_S=0 ${env} ${SCRIPTS}/restore-live.sh /backups/${made.name} --maintenance 2>&1`);
  const rolled = restored('RESTORE_TEST_FAIL_AFTER_SWAP=1');
  check('a restore that rolls back', 2, rolled.status);
  if (rolled.status !== 2) console.log(rolled.stdout.split('\n').slice(-12).join('\n'));
  check('leaves the mark of this installation as it was', 'live', sh(`cat ${mark}`).stdout);
  const ok = restored();
  check('a restore that succeeds', 0, ok.status);
  if (ok.status !== 0) console.log(ok.stdout.split('\n').slice(-12).join('\n'));
  check('does not bring the mark of the archive either', 'live', sh(`cat ${mark}`).stdout);

  // A restore onto a new server is the first time these volumes hold an installation.
  must(`rm -f ${mark}`);
  const failed = restored('RESTORE_TEST_FAIL_AFTER_SWAP=1');
  check('without a mark, a restore that rolls back writes none', [2, false], [failed.status, sh(`test -e ${mark}`).status === 0]);
  // The counts are compared with the set, so a user has to be in it.
  sql(`insert into users (id, email, "passwordHash", "displayName", "updatedAt") values (gen_random_uuid(), 'dummy@example.test', 'dummy-hash', 'Dummy', now())`);
  const withUser = backup();
  check('a backup of an installation with a user', 0, withUser.status);
  const fresh = sh(`MAINTENANCE_SETTLE_S=0 ${SCRIPTS}/restore-live.sh /backups/${withUser.name} --maintenance 2>&1`);
  check('a restore that succeeds', 0, fresh.status);
  if (fresh.status !== 0) console.log(fresh.stdout.split('\n').slice(-12).join('\n'));
  check('records the installation outside the database', true, sh(`test -e ${mark}`).status === 0);
  sql(`delete from users where email = 'dummy@example.test'`);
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

console.log(`host ${os.arch()}, run ${RUN}`);
if (!fs.existsSync(path.join(ROOT, 'deploy/scripts/backup.sh'))) throw new Error('repository root not found');
try {
  setUp();
  scenarios();
  retention();
  // Before the recovery section, whose stand-in for a signal leaves the lock held a while.
  installationMark();
  recoveryLock();
} finally {
  tearDown();
}
t.done();
