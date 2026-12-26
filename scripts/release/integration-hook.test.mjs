// L01-07: the local integration hook truncates tables, so it must refuse any database that
// is not a local test database. A refused URL exits 1 before vitest runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const HOOK = join(ROOT, '.husky/pre-commit-integration-tests');
const run = (url) => spawnSync('sh', [HOOK], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, TEST_DATABASE_URL: url } });

test('a remote database host is refused before any test runs', () => {
  const r = run('postgresql://u:p@db.example.com:5432/homeerp_test');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /só correm em localhost/);
});

test('a local database without a test name is refused', () => {
  const r = run('postgresql://u:p@localhost:5432/homeerp');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /não tem nome de teste/);
});

test('an unset TEST_DATABASE_URL still skips the hook', () => {
  const r = spawnSync('sh', [HOOK], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(r.status, 0);
});
