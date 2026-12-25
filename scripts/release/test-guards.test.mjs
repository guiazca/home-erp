// The guards of the scripts that write to a target given on the command line or in the environment.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Loaded here: the static imports of this folder stay within it (ci-workflow.test.mjs). It needs no install.
const { claimTestBackupDir, probeOutcome, TEST_DIR_MARKER } = await import('../lib/test-target.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'guards-')));
after(() => fs.rmSync(work, { recursive: true, force: true }));
const dir = (name) => {
  const p = path.join(work, name);
  fs.mkdirSync(p, { recursive: true });
  return p;
};

test('the functional audit refuses any address that is not local, before any request', () => {
  for (const base of ['https://erp.example.com', 'http://192.0.2.1:3333', 'http://127.0.0.1.example.com:3333', 'http://localhost:3333/x']) {
    const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/audit-functional.mjs'), base], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(run.status, 2, base);
    assert.match(run.stderr, /Recusado/);
  }
});

test('a backup directory outside a test folder is refused, also through a link', () => {
  const real = dir('srv/backups/home-erp');
  assert.throws(() => claimTestBackupDir(real), /home-erp-test/);
  const link = path.join(work, 'home-erp-test-link');
  fs.symlinkSync(real, link);
  assert.throws(() => claimTestBackupDir(link), /home-erp-test/);
  assert.deepEqual(fs.readdirSync(real), []);
  assert.throws(() => claimTestBackupDir(path.join(work, 'home-erp-test-missing')), /não existe/);
});

test('a test folder that already holds sets of someone else is refused and left as it was', () => {
  const p = dir('home-erp-test-used');
  fs.mkdirSync(path.join(p, 'home-erp-20260101T000000Z'));
  assert.throws(() => claimTestBackupDir(p), /já tem conteúdo/);
  assert.deepEqual(fs.readdirSync(p), ['home-erp-20260101T000000Z']);
});

test('an empty test folder is accepted, and again on the next run', () => {
  const p = dir('home-erp-test-new');
  assert.equal(claimTestBackupDir(p), p);
  fs.mkdirSync(path.join(p, 'home-erp-20260101T000000Z'));
  assert.equal(claimTestBackupDir(p), p);
  assert.ok(fs.existsSync(path.join(p, TEST_DIR_MARKER)));
});

test('the backup test itself applies the guard before it touches the stack', () => {
  const envFile = path.join(work, 'env');
  fs.writeFileSync(envFile, 'POSTGRES_USER=x\n');
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/test-backup-restore.mjs')], {
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, COMPOSE_PROJECT_NAME: 'home-erp-test', ENV_FILE: envFile, BACKUP_HOST_DIR: dir('real-backups') },
  });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Recusado: BACKUP_HOST_DIR/);
});

test('a network probe that did not run is never read as «unreachable»', () => {
  assert.equal(probeOutcome({ status: 28, stdout: '000', stderr: '' }), 'unreachable');
  assert.equal(probeOutcome({ status: 6, stdout: '000', stderr: '' }), 'unreachable');
  assert.equal(probeOutcome({ status: 0, stdout: '200', stderr: '' }), '200');
  for (const failed of [
    { status: 1, stdout: '', stderr: 'service "web" is not running' },
    { status: 127, stdout: '', stderr: 'curl: not found' },
    { status: null, stdout: null, stderr: null },
    { status: 0, stdout: '', stderr: '' },
  ])
    assert.match(probeOutcome(failed), /did not run/);
});
