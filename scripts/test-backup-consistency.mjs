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
  const r = spawnSync('docker', ['exec', '-i', AGENT, 'bash', '-c', `cat > ${file} && chmod ${mode} ${file}`], {
    input: content,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`could not write ${file}: ${r.stderr}`);
};

const sets = () => must('ls -1A /backups').split('\n').filter(Boolean).sort();
const fileCount = () => Number(sql('select count(*) from core.file_objects'));

/** Runs backup.sh with the fault-injecting wrappers first on PATH. */
const backup = (flags = [], args = '') => {
  must('rm -f /inject/flags/*');
  for (const flag of flags) must(`touch /inject/flags/${flag}`);
  const r = sh(`PATH=/inject/bin:$PATH BACKUP_DIR=/backups ${SCRIPTS}/backup.sh ${args} 2>&1`);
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
  if (result.status !== 0) {
    console.log(result.log.split('\n').slice(-12).join('\n'));
    return;
  }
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
  Number(
    sql(
      "select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'",
    ),
  );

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
  const url = `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/homeerp?schema=public`;
  execFileSync('pnpm', ['--filter', '@home-erp/api', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  // The scripts under test are mounted from this working tree.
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
    `${path.join(ROOT, 'deploy/scripts')}:${SCRIPTS}:ro`,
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

  must('mkdir -p /inject/bin /inject/flags');
  const realPgDump = must('command -v pg_dump');
  const realTar = must('command -v tar');

  // One synthetic import: the stored original, its file_objects row, and one more
  // household so that the reference counts change as well.
  writeInAgent(
    '/inject/add-import.sh',
    `#!/usr/bin/env bash
set -euo pipefail
key="$(cat /proc/sys/kernel/random/uuid)"
mkdir -p "$FILES_DIR/${HOUSEHOLD}"
printf 'synthetic;statement;%s\\n' "$key" > "$FILES_DIR/${HOUSEHOLD}/$key"
sum="$(sha256sum "$FILES_DIR/${HOUSEHOLD}/$key" | cut -d' ' -f1)"
size="$(wc -c < "$FILES_DIR/${HOUSEHOLD}/$key" | tr -d ' ')"
psql -X -q -v ON_ERROR_STOP=1 <<SQL
begin;
insert into core.file_objects (id, "householdId", "storageKey", "originalName", "mimeDeclared", "sizeBytes", sha256)
  values (gen_random_uuid(), '${HOUSEHOLD}', '$key', 'synthetic.csv', 'text/csv', $size, '$sum');
insert into core.households (id, name, "updatedAt") values (gen_random_uuid(), 'synthetic-$key', now());
commit;
SQL
`,
    '755',
  );

  writeInAgent(
    '/inject/bin/pg_dump',
    `#!/usr/bin/env bash
if [[ -f /inject/flags/fail-dump ]]; then echo 'injected pg_dump failure' >&2; exit 1; fi
if [[ -f /inject/flags/before-dump ]]; then /inject/add-import.sh >&2; fi
${realPgDump} "$@"; status=$?
if [[ -f /inject/flags/after-dump ]]; then /inject/add-import.sh >&2; fi
exit $status
`,
    '755',
  );

  writeInAgent(
    '/inject/bin/tar',
    `#!/usr/bin/env bash
if [[ "$1" == czf && -f /inject/flags/during-pack ]]; then
  # One import while tar is reading the directory it will land in.
  rm -f /inject/imported-during-pack
  exec ${realTar} czf "$2" --checkpoint=1 \\
    --checkpoint-action=exec='[ -f /inject/imported-during-pack ] || { /inject/add-import.sh >&2 && touch /inject/imported-during-pack; }' "\${@:3}"
fi
${realTar} "$@"; status=$?
if [[ "$1" == czf && -f /inject/flags/after-pack ]]; then /inject/add-import.sh >&2; fi
exit $status
`,
    '755',
  );

  sql(`insert into core.households (id, name, "updatedAt") values ('${HOUSEHOLD}', 'synthetic', now())`);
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
  checkRestorable('import during archive', during);

  section('D4. A row the originals check cannot parse is never skipped');
  sql(
    `insert into core.file_objects (id, "householdId", "storageKey", "originalName", "mimeDeclared", "sizeBytes", sha256) values (gen_random_uuid(), '${HOUSEHOLD}', 'has space', 'synthetic.csv', 'text/csv', 1, 'abc')`,
  );
  const beforeOdd = sets();
  checkRefused('unreadable row without a file', beforeOdd, backup());
  sql(`delete from core.file_objects where "storageKey" = 'has space'`);

  section('E. BKP-003: a stored original was altered');
  const victim = sql('select "householdId" || chr(47) || "storageKey" from core.file_objects order by "storageKey" limit 1');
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
  check(
    'safety backup: the set is marked',
    '1',
    safety.name ? /originals_damaged=(\d+)/.exec(must(`cat /backups/${safety.name}/INFO.txt`))?.[1] : null,
  );
  check('safety backup: the rehearsal still refuses it', false, safety.name ? rehearse(safety.name).ok : null);

  must(`cp /inject/original /data/files/${victim}`);
  const restored = backup();
  checkRestorable('after putting the original back', restored);
  check(
    'a complete set carries no damage mark',
    false,
    /originals_damaged/.test(restored.name ? must(`cat /backups/${restored.name}/INFO.txt`) : 'originals_damaged'),
  );

  section('G. A file on disk without a database row is harmless');
  must(`printf 'orphan' > /data/files/${HOUSEHOLD}/orphan-without-row`);
  checkRestorable('orphan file', backup());

  section('H. A failed dump leaves no set and no open database session');
  before = sets();
  checkRefused('failed dump', before, backup(['fail-dump']));
  check('no database session left behind', 0, leftoverSessions());

  section('I. Continuous writes and imports, each backup rehearsed');
  writeInAgent(
    '/inject/loop.sh',
    '#!/usr/bin/env bash\nwhile [[ -f /inject/loop-on ]]; do /inject/add-import.sh; sleep 0.02; done\ntouch /inject/loop-done\n',
    '755',
  );
  // Um ROUNDS inválido (0, NaN, texto) não pode deixar a asserção abaixo vacuamente verdadeira (L13-08).
  const rounds = Number(process.env.ROUNDS ?? 8);
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error(`ROUNDS tem de ser um inteiro >= 1 (recebido: ${process.env.ROUNDS})`);
  must('rm -f /inject/loop-done && touch /inject/loop-on');
  docker('exec', '-d', AGENT, '/inject/loop.sh');
  const rows = [fileCount()];
  try {
    for (let i = 1; i <= rounds; i++) {
      // Two sets cannot share a timestamp name; backup.sh waits for the next second.
      checkRestorable(`continuous writes, round ${i}`, backup());
      rows.push(fileCount());
    }
  } finally {
    must(
      'rm -f /inject/loop-on; for _ in $(seq 1 100); do [[ -f /inject/loop-done ]] && break; sleep 0.1; done; test -f /inject/loop-done',
    );
  }
  check('todas as rondas correram', rounds + 1, rows.length);
  check(
    'imports really happened during every round',
    true,
    rows.every((n, i) => i === 0 || n > rows[i - 1]),
  );
  check('no database session left behind', 0, leftoverSessions());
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
} finally {
  tearDown();
}
t.done();
