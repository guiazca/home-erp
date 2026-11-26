// The CI scope decides what is NOT verified, so it is tested like any gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from './packages.mjs';

const SCRIPT = join(ROOT, 'scripts/ci-scope.sh');

function scopeOf(files, baseOverride) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-scope-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    for (const file of files) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), 'x');
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'change');
    return execFileSync('bash', [SCRIPT, baseOverride ?? base], { cwd: dir, encoding: 'utf8' }).trim().split('\n').join(' ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('documentation only: nothing but the secret scan', () => {
  assert.equal(scopeOf(['docs/a.md', 'README.md', 'apps/web/src/ui/README.md', 'docs/x/y.png']), 'code=false database=false');
});

test('web or deploy changes run the checks without a database', () => {
  assert.equal(scopeOf(['apps/web/src/App.tsx', 'docs/a.md']), 'code=true database=false');
  assert.equal(scopeOf(['deploy/nginx.conf']), 'code=true database=false');
});

test('API, migrations and dependencies also run the integration tests', () => {
  for (const file of ['apps/api/src/a.ts', 'apps/api/prisma/migrations/1/migration.sql', 'pnpm-lock.yaml', '.github/workflows/ci.yml']) {
    assert.equal(scopeOf(['docs/a.md', file]), 'code=true database=true', file);
  }
});

test('an unknown base runs everything', () => {
  for (const base of ['', '0'.repeat(40), 'f'.repeat(40)]) {
    assert.equal(scopeOf(['docs/a.md'], base), 'code=true database=true', JSON.stringify(base));
  }
});
