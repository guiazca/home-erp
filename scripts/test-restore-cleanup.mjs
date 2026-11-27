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
// Do not run while something else is creating Docker containers or volumes.
// Everything this test creates is named home-erp-test-rcl* (plus one anonymous
// sentinel volume) and is removed at the end.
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
const PASSWORD = 'synthetic-cleanup-only';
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

const fromLib = (name) =>
  execFileSync('bash', ['-c', `source "$1"; printf '%s' "$${name}"`, 'bash', path.join(ROOT, 'deploy/scripts/lib.sh')], { encoding: 'utf8' });

function waitForTcp() {
  for (let i = 0; i < 300; i++) {
    if (quiet('exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'homeerp', '-q').status === 0) return;
    spawnSync('sleep', ['0.2']);
  }
  throw new Error('PostgreSQL did not become ready');
}

function buildSet() {
  docker('run', '-d', '--name', PG, '--tmpfs', '/var/lib/postgresql/data', '-p', '127.0.0.1::5432',
    '-e', `POSTGRES_PASSWORD=${PASSWORD}`, '-e', 'POSTGRES_DB=homeerp', IMAGE);
  waitForTcp();
  const port = docker('port', PG, '5432/tcp').split('\n')[0].split(':').pop();
  execFileSync('pnpm', ['--filter', '@home-erp/api', 'exec', 'prisma', 'migrate', 'deploy'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, DATABASE_URL: `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/homeerp?schema=public` },
  });
  const psql = (query) => docker('exec', PG, 'psql', '-X', '-U', 'postgres', '-d', 'homeerp', '-At', '-F', ' ', '-v', 'ON_ERROR_STOP=1', '-c', query);
  fs.mkdirSync(set);
  fs.writeFileSync(path.join(set, 'db.dump'),
    execFileSync('docker', ['exec', PG, 'pg_dump', '-U', 'postgres', '-d', 'homeerp', '-Fc', '--no-owner'], { maxBuffer: 64 * 1024 * 1024 }));
  fs.writeFileSync(path.join(set, 'counts.txt'), `${psql(fromLib('COUNT_SQL'))}\n`);
  fs.writeFileSync(path.join(set, 'migrations.txt'), `${psql(fromLib('MIG_SQL'))}\n`);
  // An empty files archive, written by the same GNU tar the product uses.
  fs.writeFileSync(path.join(set, 'files.tar.gz'),
    execFileSync('docker', ['exec', PG, 'bash', '-c', 'mkdir -p /tmp/empty && tar czf - -C /tmp/empty .']));
  const sums = ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt']
    .map((f) => `${createHash('sha256').update(fs.readFileSync(path.join(set, f))).digest('hex')}  ${f}`);
  fs.writeFileSync(path.join(set, 'SHA256SUMS'), `${sums.join('\n')}\n`);
  fs.writeFileSync(path.join(set, 'INFO.txt'), 'created_utc=20260101T000000Z app_version=0.4.0 kind=regular meta=2\n');
  docker('rm', '-f', '-v', PG);
}

/** Things that exist before the rehearsal and must survive it. */
function createSentinels() {
  docker('volume', 'create', SENTINEL_VOLUME);
  anonymousSentinel = docker('volume', 'create');
  // A stopped container that uses an anonymous volume, like any other stopped database.
  docker('create', '--name', SENTINEL_CONTAINER, '--network', 'none', '-e', 'POSTGRES_PASSWORD=x', IMAGE);
}

function checkUntouched(label, before) {
  const after = { containers: containers(), volumes: volumes() };
  check(`${label}: no container left behind`, [], added(before.containers, after.containers));
  check(`${label}: no volume left behind`, [], added(before.volumes, after.volumes));
  check(`${label}: no container that existed before is gone`, [], removed(before.containers, after.containers));
  check(`${label}: no volume that existed before is gone`, [], removed(before.volumes, after.volumes));
  // A failed check must not make the next case compare against leftovers.
  for (const name of added(before.containers, after.containers)) quiet('rm', '-f', '-v', name);
  for (const name of added(before.volumes, after.volumes)) quiet('volume', 'rm', name);
}

const snapshot = () => ({ containers: containers(), volumes: volumes() });
const rehearse = () => spawnSync('bash', [SCRIPT, set], { encoding: 'utf8' });

/** Terminates the rehearsal once its temporary container exists. */
function rehearseAndTerminate(before) {
  return new Promise((resolve, reject) => {
    const child = spawn('bash', [SCRIPT, set], { stdio: 'ignore', detached: true });
    const watch = setInterval(() => {
      if (added(before.containers, containers()).some((n) => n.startsWith('home-erp-restore-'))) {
        clearInterval(watch);
        process.kill(-child.pid, 'SIGTERM');
      }
    }, 100);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      clearInterval(watch);
      resolve({ code, signal });
    });
  });
}

async function scenarios() {
  buildSet();
  createSentinels();

  section('A. A successful rehearsal');
  let before = snapshot();
  const ok = rehearse();
  check('the rehearsal succeeds', 0, ok.status);
  if (ok.status !== 0) console.log(`${ok.stdout}${ok.stderr}`.split('\n').slice(-12).join('\n'));
  checkUntouched('success', before);

  section('B. A rehearsal that fails');
  const counts = path.join(set, 'counts.txt');
  const original = fs.readFileSync(counts);
  const sumsFile = path.join(set, 'SHA256SUMS');
  const originalSums = fs.readFileSync(sumsFile);
  fs.writeFileSync(counts, 'users 999\n');
  fs.writeFileSync(sumsFile, originalSums.toString().replace(/^\S+(  counts\.txt)$/m, `${createHash('sha256').update('users 999\n').digest('hex')}$1`));
  before = snapshot();
  const bad = rehearse();
  check('the rehearsal fails on different counts', true, bad.status !== 0 && /contagens diferentes/.test(bad.stderr + bad.stdout));
  checkUntouched('failure', before);
  fs.writeFileSync(counts, original);
  fs.writeFileSync(sumsFile, originalSums);

  section('C. A rehearsal that is terminated while its database runs');
  before = snapshot();
  await rehearseAndTerminate(before);
  spawnSync('sleep', ['2']);
  checkUntouched('terminated', before);

  section('D. The sentinels');
  check('the named volume is still there', true, volumes().includes(SENTINEL_VOLUME));
  check('the unrelated anonymous volume is still there', true, volumes().includes(anonymousSentinel));
  check('the unrelated stopped container is still there', true, containers().includes(SENTINEL_CONTAINER));
}

function tearDown() {
  quiet('rm', '-f', '-v', PG, SENTINEL_CONTAINER);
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
