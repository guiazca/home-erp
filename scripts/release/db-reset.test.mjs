// L01-08: db:reset deletes the database in DATABASE_URL without asking. The guard refuses
// any host that is not local and any database name that is not a test or development one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const GUARD = join(ROOT, 'scripts/db-reset-guard.sh');
const run = (url) => spawnSync('bash', [GUARD], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, DATABASE_URL: url } });

test('a remote host is refused', () => {
  const r = run('postgresql://u:p@db.example.com:5432/homeerp_test');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /não é local/);
});

test('a local database with a production-like name is refused', () => {
  const r = run('postgresql://u:p@localhost:5432/homeerp');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /não tem nome de teste/);
});

test('a local test database is accepted and its target is shown', () => {
  const r = run('postgresql://u:p@localhost:5432/homeerp_test?schema=public');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /homeerp_test/);
});
