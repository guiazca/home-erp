#!/usr/bin/env node
// An installation that had data and lost its database must not come back empty and
// open to whoever registers first (QA-001 BKP-010, owner decision D6).
//
//   node scripts/test-boot-guard.mjs
//
// Needs Docker. Runs the real API image, entrypoint included, with a read-only
// file system as in compose.prod.yaml, against a disposable PostgreSQL and a
// files volume of its own. Synthetic data only. Everything it creates is named
// home-erp-test-boot* and is removed at the end. API_IMAGE reuses an already
// built API image (also to see these checks fail against an older one).
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecker } from './lib/client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = `home-erp-test-boot${process.pid}`;
const NET = `${RUN}-net`;
const PG = `${RUN}-pg`;
const API = `${RUN}-api`;
const IMAGE = process.env.API_IMAGE ?? 'home-erp-test-boot-api:local';
const PASSWORD = 'dummy-boot-guard-only';
const MARK = '.home-erp-installation';

const t = createChecker('startup guard (disposable Docker environment)');
const { check, section } = t;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const quiet = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const pause = (seconds) => spawnSync('sleep', [String(seconds)]);

const sql = (query, db = 'postgres') => {
  const r = spawnSync('docker', ['exec', '-i', PG, 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], {
    input: query,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`sql failed: ${query}\n${r.stderr}`);
  return r.stdout.trim();
};
const databaseExists = (name) => sql(`select count(*) from pg_database where datname = '${name}'`) === '1';
const tableCount = (db) => Number(sql("select count(*) from pg_tables where schemaname in ('core','finance')", db));
const closeDatabase = (db) =>
  sql(`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()`);

let filesVolume = '';
let volumes = 0;
const newFilesVolume = () => {
  filesVolume = `${RUN}-files${++volumes}`;
  docker('volume', 'create', filesVolume);
};
/** Runs a command in the files volume, as the user the API runs as. */
const inVolume = (script) =>
  quiet('run', '--rm', '--network', 'none', '-v', `${filesVolume}:/data/files`, '--entrypoint', 'sh', IMAGE, '-c', script);
const filesInVolume = () => inVolume('ls -1A /data/files').stdout.trim().split('\n').filter(Boolean).sort();

const stopApi = () => quiet('rm', '-f', API);

/** Starts the API container and waits until it serves or exits. */
function boot() {
  stopApi();
  docker(
    'run',
    '-d',
    '--name',
    API,
    '--network',
    NET,
    '--read-only',
    '--tmpfs',
    '/tmp',
    '--cap-drop',
    'ALL',
    '-v',
    `${filesVolume}:/data/files`,
    '-e',
    'NODE_ENV=production',
    '-e',
    'API_HOST=0.0.0.0',
    '-e',
    'STORAGE_DIR=/data/files',
    '-e',
    `DATABASE_URL=postgresql://postgres:${PASSWORD}@${PG}:5432/homeerp?schema=public&connect_timeout=5`,
    '-e',
    'SESSION_SECRET=dummy-session-secret-for-the-boot-test-0000',
    IMAGE,
  );
  for (let i = 0; i < 180; i++) {
    const [running, code] = docker('inspect', '-f', '{{.State.Running}} {{.State.ExitCode}}', API).split(' ');
    const logs = () => {
      const r = quiet('logs', API);
      return r.stdout + r.stderr;
    };
    if (running !== 'true') return { serving: false, code: Number(code), logs: logs() };
    if (call('GET', '/health/ready').status === 200) return { serving: true, code: null, logs: logs() };
    pause(0.5);
  }
  throw new Error('the API neither served nor exited');
}

/** An HTTP request from inside the API container. */
function call(method, url, body) {
  const script = `fetch('http://127.0.0.1:3333${url}', { method: '${method}', headers: { 'content-type': 'application/json' }, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} })
    .then(async (r) => console.log(JSON.stringify({ status: r.status, text: await r.text() })))
    .catch(() => console.log(JSON.stringify({ status: 0, text: '' })))`;
  const r = quiet('exec', API, 'node', '-e', script);
  try {
    return JSON.parse(r.stdout.trim());
  } catch {
    return { status: 0, text: '' };
  }
}
const registrationOpen = () => /"registrationOpen":true/.test(call('GET', '/api/v1/instance/public').text);
const register = (email) =>
  call('POST', '/api/v1/auth/register', { email, password: 'dummy-palavra-passe-longa', displayName: 'Dummy' }).status;

/** The refusal: the container exits and says why, and nothing was created. */
function checkRefused(label, result) {
  check(`${label}: the API does not start`, false, result.serving);
  check(
    `${label}: it says the installation had data and how to recover`,
    [true, true],
    [/PARADO: esta instalação já tinha dados/.test(result.logs), /09-backup-e-restauracao/.test(result.logs)],
  );
  check(`${label}: no migration was run`, false, /prisma migrate deploy|migrations? (have been|to apply|found)/i.test(result.logs));
}

function setUp() {
  if (!process.env.API_IMAGE) {
    console.log(`building ${IMAGE}`);
    execFileSync('docker', ['build', '-q', '-f', 'deploy/Dockerfile.api', '-t', IMAGE, '.'], {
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
    '-e',
    `POSTGRES_PASSWORD=${PASSWORD}`,
    '-e',
    'POSTGRES_DB=homeerp',
    'postgres:17-bookworm',
  );
  for (let i = 0; ; i++) {
    if (quiet('exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'homeerp', '-q').status === 0) break;
    if (i > 300) throw new Error('PostgreSQL did not become ready');
    pause(0.2);
  }
  newFilesVolume();
}

function scenarios() {
  section('A. A new installation starts on the empty database and takes its first administrator');
  const first = boot();
  check('it serves, with registration open', [true, true], [first.serving, first.serving && registrationOpen()]);
  if (!first.serving) {
    console.log(first.logs.split('\n').slice(-20).join('\n'));
    return;
  }
  check('before any user there is no mark', false, filesInVolume().includes(MARK));
  stopApi();
  const again = boot();
  check('restarted before any user, it is still a new installation', [true, true], [again.serving, registrationOpen()]);
  // A copy of the schema without any user, for later.
  stopApi();
  closeDatabase('homeerp');
  sql('create database homeerp_schema template homeerp');
  boot();
  check('the first user registers', 201, register('dummy-owner@example.test'));
  check('and the installation is recorded in the files volume', true, filesInVolume().includes(MARK));

  section('B. The database is emptied while the API runs');
  check('control: restarted with its data it serves', true, boot().serving);
  // Swapped under the running API: it reconnects to an empty database.
  sql('alter database homeerp allow_connections false');
  closeDatabase('homeerp');
  sql('alter database homeerp rename to homeerp_kept');
  sql('alter database homeerp_kept allow_connections true');
  sql('create database homeerp template homeerp_schema');
  let state = { status: 0 };
  for (let i = 0; i < 80 && state.status !== 200; i++) {
    pause(0.5);
    state = call('GET', '/api/v1/instance/public');
  }
  check('registration is reported closed', [200, false], [state.status, /"registrationOpen":true/.test(state.text ?? '')]);
  check('and a stranger cannot register', 403, register('dummy-stranger@example.test'));
  check('no user was created', '0', sql('select count(*) from core.users', 'homeerp'));

  section('C. Restarted on a database that has the tables and no user');
  checkRefused('no users', boot());

  section('D. Restarted on a database without tables (a new PostgreSQL volume)');
  stopApi();
  sql('drop database homeerp with (force)');
  sql('create database homeerp');
  checkRefused('blank', boot());
  check('no table was created', 0, tableCount('homeerp'));

  section('E. Restarted with the database missing');
  stopApi();
  sql('drop database homeerp with (force)');
  checkRefused('missing', boot());
  check('the database was not created', false, databaseExists('homeerp'));

  section('F. With the data back it starts again');
  stopApi();
  sql('alter database homeerp_kept rename to homeerp');
  const back = boot();
  check('it serves, and the user is there', [true, '1'], [back.serving, sql('select count(*) from core.users', 'homeerp')]);

  section('G. An installation from before the mark: its files say it had data');
  stopApi();
  inVolume(`rm -f /data/files/${MARK}; mkdir -p /data/files/dummy-household; printf synthetic > /data/files/dummy-household/original`);
  closeDatabase('homeerp');
  sql('alter database homeerp rename to homeerp_kept');
  checkRefused('files and no mark', boot());
  check('the database was not created', false, databaseExists('homeerp'));
  stopApi();
  sql('alter database homeerp_kept rename to homeerp');
  check('updated with its data in place, it serves', true, boot().serving);
  check('and the mark is written at startup', true, filesInVolume().includes(MARK));

  section('H. PostgreSQL does not answer: nothing is assumed');
  stopApi();
  docker('stop', PG);
  const down = boot();
  check('the API does not start', false, down.serving);
  check(
    'it says it could not check, and ran no migration',
    [true, false],
    [/não foi possível verificar/.test(down.logs), /prisma migrate deploy/.test(down.logs)],
  );
  stopApi();
  // The data directory is in memory: this server comes back new and blank.
  docker('start', PG);
  for (let i = 0; i < 300 && quiet('exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'homeerp', '-q').status !== 0; i++)
    pause(0.2);
  checkRefused('PostgreSQL back with a new volume', boot());

  section('I. A new server, with new volumes, starts');
  stopApi();
  newFilesVolume();
  check('it serves with registration open', [true, true], [boot().serving, registrationOpen()]);
}

function tearDown() {
  quiet('rm', '-f', '-v', API, PG);
  for (let i = 1; i <= volumes; i++) quiet('volume', 'rm', `${RUN}-files${i}`);
  quiet('network', 'rm', NET);
  const left = [
    quiet('ps', '-a', '--filter', `name=${RUN}`, '--format', '{{.Names}}').stdout.trim(),
    quiet('volume', 'ls', '--filter', `name=${RUN}`, '--format', '{{.Name}}').stdout.trim(),
    quiet('network', 'ls', '--filter', `name=${RUN}`, '--format', '{{.Name}}').stdout.trim(),
  ].filter(Boolean);
  console.log(left.length ? `CLEANUP INCOMPLETE: ${left.join(', ')}` : 'cleanup verified: no container, volume or network left');
}

try {
  setUp();
  scenarios();
} finally {
  tearDown();
}
t.done();
