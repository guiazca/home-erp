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
    const from = typeof baseOverride === 'function' ? baseOverride(git) : (baseOverride ?? base);
    return execFileSync('bash', [SCRIPT, from], { cwd: dir, encoding: 'utf8' }).trim().split('\n').join(' ');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The scope is written as one `name=value` pair per key, in this order.
const KEYS = ['code', 'database', 'api', 'web', 'other', 'storybook', 'all'];
const scope = (flags) => KEYS.map((key) => `${key}=${flags[key] ? 'true' : 'false'}`).join(' ');
const NOTHING = {};
const EVERYTHING = { code: true, database: true, api: true, web: true, other: true, storybook: true, all: true };

test('design-system changes also run the Storybook build', () => {
  assert.equal(scopeOf(['apps/web/src/ui/index.tsx']), scope({ code: true, web: true, storybook: true }));
  assert.equal(scopeOf(['apps/web/src/ui/stories/campos/field.stories.tsx']), scope({ code: true, web: true, storybook: true }));
  assert.equal(scopeOf(['apps/web/.storybook/main.ts']), scope({ code: true, web: true, storybook: true }));
  assert.equal(scopeOf(['apps/web/src/styles.css']), scope({ code: true, web: true, storybook: true }));
});

test('application changes outside the design system do not run the Storybook build', () => {
  assert.equal(scopeOf(['apps/web/src/pages/AccountsPage.tsx']), scope({ code: true, web: true }));
});

test('documentation only: nothing runs', () => {
  assert.equal(scopeOf(['docs/a.md', 'README.md', 'apps/web/src/ui/README.md', 'docs/x/y.png']), scope(NOTHING));
});

test('web changes run only the web checks, without a database', () => {
  assert.equal(scopeOf(['apps/web/src/App.tsx', 'docs/a.md']), scope({ code: true, web: true }));
});

test('API changes run the API checks and the integration tests', () => {
  for (const file of ['apps/api/src/a.ts', 'apps/api/prisma/migrations/1/migration.sql']) {
    assert.equal(scopeOf(['docs/a.md', file]), scope({ code: true, database: true, api: true }), file);
  }
});

test('a shared package runs everything, since its consumers are not known here', () => {
  assert.equal(scopeOf(['packages/i18n/src/index.ts']), scope(EVERYTHING));
});

test('other code runs only the other packages', () => {
  assert.equal(scopeOf(['apps/mcp-server/src/tools.ts']), scope({ code: true, other: true }));
  assert.equal(scopeOf(['deploy/nginx.conf']), scope({ code: true, other: true }));
});

test('a web and an API change run both, with the database', () => {
  assert.equal(scopeOf(['apps/web/src/App.tsx', 'apps/api/src/a.ts']), scope({ code: true, database: true, api: true, web: true }));
});

test('a shared file runs everything: the install, the workspace and the CI itself', () => {
  for (const file of ['pnpm-lock.yaml', 'package.json', '.github/workflows/ci.yml', 'scripts/ci-run.sh', 'scripts/ci-integration.sh', 'tsconfig.base.json']) {
    assert.equal(scopeOf(['docs/a.md', file]), scope(EVERYTHING), file);
  }
});

// TST-010: a diff that fails says nothing about what changed.
test('a git diff that fails runs everything', () => {
  // A base that exists but shares no history with HEAD: `base...HEAD` has no merge base.
  const unrelated = (git) => git('commit-tree', git('rev-parse', 'HEAD^{tree}').trim(), '-m', 'unrelated').trim();
  assert.equal(scopeOf(['apps/api/src/a.ts'], unrelated), scope(EVERYTHING));
});

// git quotes such a path by default, and the quoted form matches no pattern.
test('a non-ASCII file name is classified like any other', () => {
  assert.equal(scopeOf(['apps/api/src/ação.ts']), scope({ code: true, database: true, api: true }));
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
