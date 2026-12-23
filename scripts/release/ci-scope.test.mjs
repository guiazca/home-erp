// The CI scope decides what is NOT verified, so it is tested like any gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from './packages.mjs';

const SCRIPT = join(ROOT, 'scripts/ci-scope.sh');

// Writes `files` in a second commit on top of `baseFiles`, then asks the scope about that diff.
function scopeOf(files, baseOverride, baseFiles = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-scope-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    for (const [file, content] of Object.entries(baseFiles)) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), content);
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    for (const file of files) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), 'x');
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'change');
    const from = typeof baseOverride === 'function' ? baseOverride(git) : (baseOverride ?? base);
    return execFileSync('bash', [SCRIPT, from], { cwd: dir, encoding: 'utf8' }).trim().split('\n').join(' ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The scope is written as one `name=value` pair per key, in this order.
const KEYS = ['fe', 'storybook', 'be', 'database', 'backup', 'all'];
const scope = (flags) => KEYS.map((key) => `${key}=${flags[key] ? 'true' : 'false'}`).join(' ');
const NOTHING = {};
const EVERYTHING = { fe: true, storybook: true, be: true, database: true, backup: true, all: true };

test('documentation only: nothing runs', () => {
  assert.equal(scopeOf(['docs/a.md', 'README.md', 'apps/web/src/ui/README.md', 'docs/x/y.png']), scope(NOTHING));
});

test('a front-end change runs only the front-end job, without the back end or the database', () => {
  assert.equal(scopeOf(['apps/web/src/App.tsx', 'docs/a.md']), scope({ fe: true }));
});

test('a design-system change runs the front end and the Storybook build, not the back end', () => {
  assert.equal(scopeOf(['apps/web/src/ui/Button.tsx']), scope({ fe: true, storybook: true }));
  assert.equal(scopeOf(['apps/web/src/styles.css']), scope({ fe: true, storybook: true }));
});

test('a Storybook configuration change runs only the Storybook build', () => {
  assert.equal(scopeOf(['apps/web/.storybook/main.ts']), scope({ storybook: true }));
});

test('an API change runs the back end and the integration tests', () => {
  for (const file of ['apps/api/src/a.ts', 'apps/api/prisma/migrations/1/migration.sql']) {
    assert.equal(scopeOf(['docs/a.md', file]), scope({ be: true, database: true }), file);
  }
});

test('the other back-end apps run the back-end job, without the database', () => {
  assert.equal(scopeOf(['apps/mcp-server/src/tools.ts']), scope({ be: true }));
});

test('a backup-agent change runs its unit tests and the backup integration suite, not the PostgreSQL one', () => {
  assert.equal(scopeOf(['apps/backup-agent/src/main.ts']), scope({ be: true, backup: true }));
  assert.equal(scopeOf(['deploy/Dockerfile.backup-agent']), scope({ be: true, backup: true }));
});

test('a backup or restore rehearsal runs the backup integration suite only', () => {
  for (const file of [
    'scripts/test-backup-consistency.mjs',
    'scripts/test-restore-recovery.mjs',
    'scripts/test-restore-cleanup.mjs',
    'scripts/test-backup-manifest.sh',
    'scripts/test-bkp021-order.sh',
    'scripts/test-upgrade.mjs',
  ]) {
    assert.equal(scopeOf(['docs/a.md', file]), scope({ backup: true }), file);
  }
});

test('the backup suite script itself is CI infrastructure: everything runs', () => {
  assert.equal(scopeOf(['scripts/ci-backup.sh']), scope(EVERYTHING));
});

test('a shared package runs everything, since its consumers are not known here', () => {
  assert.equal(scopeOf(['packages/i18n/src/index.ts']), scope(EVERYTHING));
});

test('an unknown path runs everything', () => {
  assert.equal(scopeOf(['deploy/nginx.conf']), scope(EVERYTHING));
});

test('a web and an API change run both, with the database', () => {
  assert.equal(scopeOf(['apps/web/src/App.tsx', 'apps/api/src/a.ts']), scope({ fe: true, be: true, database: true }));
});

test('a shared file runs everything: the install, the workspace and the CI itself', () => {
  for (const file of ['package.json', '.github/workflows/ci.yml', 'scripts/ci-run.sh', 'scripts/ci-integration.sh', 'tsconfig.base.json']) {
    assert.equal(scopeOf(['docs/a.md', file]), scope(EVERYTHING), file);
  }
});

// A lockfile change needs only the jobs of the importers it changes.
const LOCK = (web, api) =>
  [
    "lockfileVersion: '9.0'",
    '',
    'importers:',
    '',
    '  .:',
    '    dependencies: {}',
    '',
    '  apps/api:',
    '    dependencies:',
    `      left-pad: ${api}`,
    '',
    '  apps/web:',
    '    dependencies:',
    `      react: ${web}`,
    '',
    'packages:',
    '',
  ].join('\n');

test('a lockfile change in the web importer runs the front end and Storybook, not the back end', () => {
  assert.equal(lockScope(LOCK('18.0.0', '1.0.0'), LOCK('18.1.0', '1.0.0')), scope({ fe: true, storybook: true }));
});

test('a lockfile change in the API importer runs the back end and the integration tests', () => {
  assert.equal(lockScope(LOCK('18.0.0', '1.0.0'), LOCK('18.0.0', '1.1.0')), scope({ be: true, database: true }));
});

// Base and change are both real lockfiles, so the importers can be compared.
function lockScope(oldLock, newLock) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-scope-lock-'));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    writeFileSync(join(dir, 'pnpm-lock.yaml'), oldLock);
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    writeFileSync(join(dir, 'pnpm-lock.yaml'), newLock);
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
    return execFileSync('bash', [SCRIPT, base], { cwd: dir, encoding: 'utf8' }).trim().split('\n').join(' ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// TST-010: a diff that fails says nothing about what changed.
test('a git diff that fails runs everything', () => {
  // A base that exists but shares no history with HEAD: `base...HEAD` has no merge base.
  const unrelated = (git) => git('commit-tree', git('rev-parse', 'HEAD^{tree}').trim(), '-m', 'unrelated').trim();
  assert.equal(scopeOf(['apps/api/src/a.ts'], unrelated), scope(EVERYTHING));
});

// git quotes such a path by default, and the quoted form matches no pattern.
test('a non-ASCII file name is classified like any other', () => {
  assert.equal(scopeOf(['apps/api/src/ação.ts']), scope({ be: true, database: true }));
  assert.equal(scopeOf(['docs/decisão.md']), scope(NOTHING));
});

// Nothing listed is not "nothing to check": the base may be ahead of HEAD.
test('an empty diff runs everything', () => {
  assert.equal(scopeOf([]), scope(EVERYTHING));
});

test('an unknown base runs everything', () => {
  for (const base of ['', '0'.repeat(40), 'f'.repeat(40)]) {
    assert.equal(scopeOf(['docs/a.md'], base), scope(EVERYTHING), JSON.stringify(base));
  }
});
