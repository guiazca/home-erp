#!/usr/bin/env node
// The host-mode restore rehearsal must leave nothing behind, and remove nothing
// that is not its own: its temporary PostgreSQL used to be removed without its
// anonymous volume, which holds a full copy of the restored database.
//
//   node scripts/test-restore-cleanup.mjs
//
// Needs Docker. Builds a small synthetic backup set from a disposable PostgreSQL
// with the real migrations, runs deploy/scripts/restore-isolated.sh in host mode,
// and compares the unfiltered lists of containers and volumes before and after.
// Run it alone: it compares unfiltered lists, so anything else creating Docker
// resources makes it fail. It never removes what it cannot prove to be its own or
// the rehearsal's: other differences are only reported. It removes what it
// creates: home-erp-test-rcl*, one anonymous sentinel volume, and the stand-in of
// case D.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecker } from './lib/client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = `home-erp-test-rcl${process.pid}`;
const PG = `${RUN}-pg`;
const SENTINEL_CONTAINER = `${RUN}-sentinel`;
const SENTINEL_VOLUME = `${RUN}-sentinel-data`;
const IMAGE = 'postgres:17-bookworm';
const PASSWORD = 'dummy-cleanup-only';
const SCRIPT = path.join(ROOT, 'deploy/scripts/restore-isolated.sh');

const t = createChecker('cleanup of the host-mode restore rehearsal');
const { check, section } = t;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const quiet = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const lines = (text) => text.split('\n').filter(Boolean).sort();
const containers = () => lines(docker('ps', '-a', '--format', '{{.Names}}'));
const volumes = () => lines(docker('volume', 'ls', '-q'));
const added = (before, after) => after.filter((item) => !before.includes(item));
const removed = (before, after) => before.filter((item) => !after.includes(item));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'home-erp-rcl-'));
const set = path.join(work, 'home-erp-20260101T000000Z');
let anonymousSentinel = null;
/** Containers this test creates with a rehearsal-like name; never the rehearsal's own. */
const foreignNames = [];

const fromLib = (name) =>
  execFileSync('bash', ['-c', `source "$1"; printf '%s' "$${name}"`, 'bash', path.join(ROOT, 'deploy/scripts/lib.sh')], {
    encoding: 'utf8',
  });

function waitForTcp() {
  for (let i = 0; i < 300; i++) {
    if (quiet('exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'homeerp', '-q').status === 0) return;
    spawnSync('sleep', ['0.2']);
  }
  throw new Error('PostgreSQL did not become ready');
}

function buildSet() {
  docker(
    'run',
    '-d',
    '--name',
    PG,
    '--tmpfs',
    '/var/lib/postgresql/data',
    '-p',
    '127.0.0.1::5432',
    '-e',
    `POSTGRES_PASSWORD=${PASSWORD}`,
    '-e',
    'POSTGRES_DB=homeerp',
    IMAGE,
  );
  waitForTcp();
  const port = docker('port', PG, '5432/tcp').split('\n')[0].split(':').pop();
  execFileSync('pnpm', ['--filter', '@home-erp/api', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, DATABASE_URL: `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/homeerp?schema=public` },
  });
  const psql = (query) =>
    docker('exec', PG, 'psql', '-X', '-U', 'postgres', '-d', 'homeerp', '-At', '-F', ' ', '-v', 'ON_ERROR_STOP=1', '-c', query);
  fs.mkdirSync(set);
  fs.writeFileSync(
    path.join(set, 'db.dump'),
    execFileSync('docker', ['exec', PG, 'pg_dump', '-U', 'postgres', '-d', 'homeerp', '-Fc', '--no-owner'], {
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
  fs.writeFileSync(path.join(set, 'counts.txt'), `${psql(fromLib('COUNT_SQL'))}\n`);
  fs.writeFileSync(path.join(set, 'migrations.txt'), `${psql(fromLib('MIG_SQL'))}\n`);
  // An empty files archive, written by the same GNU tar the product uses.
  fs.writeFileSync(
    path.join(set, 'files.tar.gz'),
    execFileSync('docker', ['exec', PG, 'bash', '-c', 'mkdir -p /tmp/empty && tar czf - -C /tmp/empty .']),
  );
  // INFO.txt first: the manifest has to cover it (meta=2 sets, RV-04).
  fs.writeFileSync(path.join(set, 'INFO.txt'), 'created_utc=20260101T000000Z app_version=0.4.0 kind=regular meta=2\n');
  const sums = ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt', 'INFO.txt'].map(
    (f) =>
      `${createHash('sha256')
        .update(fs.readFileSync(path.join(set, f)))
        .digest('hex')}  ${f}`,
  );
  fs.writeFileSync(path.join(set, 'SHA256SUMS'), `${sums.join('\n')}\n`);
  docker('rm', '-f', '-v', PG);
}

/** Things that exist before the rehearsal and must survive it. */
function createSentinels() {
  docker('volume', 'create', SENTINEL_VOLUME);
  anonymousSentinel = docker('volume', 'create');
  // A stopped container that uses an anonymous volume, like any other stopped database.
  docker('create', '--name', SENTINEL_CONTAINER, '--network', 'none', '-e', 'POSTGRES_PASSWORD=x', IMAGE);
}

/**
 * Runs the rehearsal and records which volumes belong to its temporary container
 * while that container exists. Only those are proven to be the rehearsal's own.
 */
function rehearse({ terminate = false, onStart } = {}) {
  return new Promise((resolve, reject) => {
    const known = new Set(containers());
    const own = { containers: new Set(), volumes: new Set(), terminated: false, output: '' };
    const child = spawn('bash', [SCRIPT, set], { detached: true });
    child.stdout.on('data', (d) => (own.output += d));
    child.stderr.on('data', (d) => (own.output += d));
    onStart?.(child.pid);
    const watch = setInterval(() => {
      for (const name of added([...known], containers())) {
        // Only this run's database: the script puts its own process id, which is the
        // child's, at the start of the token in the name. Another rehearsal running
        // at the same time is not ours.
        if (!name.startsWith(`home-erp-restore-${child.pid}-`)) continue;
        const mounts = quiet('inspect', name, '--format', '{{range .Mounts}}{{.Name}} {{end}}');
        if (mounts.status !== 0) continue;
        own.containers.add(name);
        // Anonymous volumes only: a named volume is never something to remove.
        for (const v of mounts.stdout
          .trim()
          .split(/\s+/)
          .filter((m) => /^[0-9a-f]{64}$/.test(m)))
          own.volumes.add(v);
        if (terminate && !own.terminated) {
          own.terminated = true;
          process.kill(-child.pid, 'SIGTERM');
        }
      }
    }, 100);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      clearInterval(watch);
      resolve({ ...own, code, signal });
    });
  });
}

/** Reports every difference; removes only what the rehearsal was seen to own. */
function checkUntouched(label, before, run) {
  const after = snapshot();
  check(`${label}: no container left behind`, [], added(before.containers, after.containers));
  check(`${label}: no volume left behind`, [], added(before.volumes, after.volumes));
  check(`${label}: no container that existed before is gone`, [], removed(before.containers, after.containers));
  check(`${label}: no volume that existed before is gone`, [], removed(before.volumes, after.volumes));
  check(`${label}: the temporary database was observed`, true, run.volumes.size > 0);
  removeOwned(run);
}

/** Removes leftovers the rehearsal was seen to own, so that one failure does not cascade. */
function removeOwned(run) {
  for (const name of run.containers) if (containers().includes(name)) quiet('rm', '-f', '-v', name);
  for (const name of run.volumes) if (volumes().includes(name)) quiet('volume', 'rm', name);
}

const snapshot = () => ({ containers: containers(), volumes: volumes() });

async function scenarios() {
  buildSet();
  createSentinels();

  section('A. A successful rehearsal');
  let before = snapshot();
  const ok = await rehearse();
  check('the rehearsal succeeds', 0, ok.code);
  if (ok.code !== 0) console.log(ok.output.split('\n').slice(-12).join('\n'));
  checkUntouched('success', before, ok);
  // Host mode cannot compare the schemas: the result has to say so instead of implying it did (L09-03).
  check('the result says that compatibility was not checked', true, /ISOLADO OK .*compatibilidade.*NÃO verificada/.test(ok.output));
  // The same run also has to say that the set passed: retention relies on it.
  const mark = path.join(set, 'REHEARSED');
  check('a successful rehearsal marks the set', true, fs.existsSync(mark));

  section('B. A rehearsal that fails');
  const counts = path.join(set, 'counts.txt');
  const original = fs.readFileSync(counts);
  const sumsFile = path.join(set, 'SHA256SUMS');
  const originalSums = fs.readFileSync(sumsFile);
  fs.writeFileSync(counts, 'users 999\n');
  fs.writeFileSync(
    sumsFile,
    originalSums.toString().replace(/^\S+(  counts\.txt)$/m, `${createHash('sha256').update('users 999\n').digest('hex')}$1`),
  );
  before = snapshot();
  const bad = await rehearse();
  check('the rehearsal fails on different counts', true, bad.code !== 0 && /contagens diferentes/.test(bad.output));
  checkUntouched('failure', before, bad);
  check('evidence against the set removes the mark', false, fs.existsSync(mark));
  fs.writeFileSync(counts, original);
  fs.writeFileSync(sumsFile, originalSums);

  section('C. A rehearsal that is terminated while its database runs');
  fs.writeFileSync(mark, 'rehearsed_utc=2026-01-01T00:00:00Z\n');
  before = snapshot();
  const stopped = await rehearse({ terminate: true });
  check('it was terminated, and did not report success', [true, true], [stopped.terminated, stopped.code !== 0 || stopped.signal !== null]);
  spawnSync('sleep', ['2']);
  checkUntouched('terminated', before, stopped);
  check('an interruption keeps the mark', true, fs.existsSync(mark));

  section("D. Someone else's container already uses a name derived from the process id");
  // The cleanup used to be armed for this name before the container existed.
  let foreign = null;
  let foreignVolume = null;
  const clash = await rehearse({
    onStart: (pid) => {
      foreign = `home-erp-restore-${pid}`;
      docker('create', '--name', foreign, '--network', 'none', '-e', 'POSTGRES_PASSWORD=x', IMAGE);
      foreignVolume = docker('inspect', foreign, '--format', '{{range .Mounts}}{{.Name}}{{end}}');
      foreignNames.push(foreign);
    },
  });
  check('the other container survives', true, containers().includes(foreign));
  check("the other container's data volume survives", true, volumes().includes(foreignVolume));
  check('the rehearsal still succeeds', 0, clash.code);
  if (foreign) quiet('rm', '-f', '-v', foreign);

  // A second rehearsal running at the same time, with a named volume of its own.
  section('D2. Another rehearsal runs at the same time');
  const other = `home-erp-restore-other${process.pid}`;
  const otherVolume = `${RUN}-other-data`;
  const concurrent = await rehearse({
    onStart: () => {
      foreignNames.push(other);
      docker('volume', 'create', otherVolume);
      setTimeout(
        () => docker('create', '--name', other, '--network', 'none', '-v', `${otherVolume}:/keep`, '-e', 'POSTGRES_PASSWORD=x', IMAGE),
        300,
      );
    },
  });
  removeOwned(concurrent);
  check('the other rehearsal was not taken as this one', false, concurrent.containers.has(other));
  check('its container survives', true, containers().includes(other));
  check('its named volume survives', true, volumes().includes(otherVolume));
  quiet('rm', '-f', '-v', other);
  quiet('volume', 'rm', otherVolume);

  section('E. The sentinels');
  check('the named volume is still there', true, volumes().includes(SENTINEL_VOLUME));
  check('the unrelated anonymous volume is still there', true, volumes().includes(anonymousSentinel));
  check('the unrelated stopped container is still there', true, containers().includes(SENTINEL_CONTAINER));
}

function tearDown() {
  quiet('rm', '-f', '-v', PG, SENTINEL_CONTAINER, ...foreignNames);
  quiet('volume', 'rm', `${RUN}-other-data`);
  quiet('volume', 'rm', SENTINEL_VOLUME, ...(anonymousSentinel ? [anonymousSentinel] : []));
  fs.rmSync(work, { recursive: true, force: true });
  const left = [...containers(), ...volumes()].filter((name) => name.startsWith(RUN) || name === anonymousSentinel);
  console.log(left.length ? `CLEANUP INCOMPLETE: ${left.join(', ')}` : 'cleanup verified: nothing of this test is left');
}

try {
  await scenarios();
} finally {
  tearDown();
}
t.done();
