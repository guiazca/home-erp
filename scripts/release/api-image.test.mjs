/**
 * The API image ships production dependencies only, and no step of its build may
 * fail in silence (QA-001 SEC-003 and TST-014).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dockerfile = readFileSync(join(root, 'deploy/Dockerfile.api'), 'utf8');
/** Instructions only, with continuation lines joined. */
const instructions = dockerfile
  .replace(/^\s*#.*$/gm, '')
  .replace(/\\\n/g, ' ')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);

// Docker reads instructions without regard to case, and a failure can be swallowed
// by `|| true`, `|| :`, `|| exit 0`, `|| echo …` or `; true` (L11-13).
function swallowsFailure(line) {
  return line.toUpperCase().startsWith('RUN') && /(\|\|\s*(true|:|exit\s+0|echo\b)|;\s*true\b)/i.test(line);
}

test('no step of the API image swallows a failure', () => {
  const swallowed = instructions.filter(swallowsFailure);
  assert.deepEqual(swallowed, []);
});

test('the swallow check catches lower-case RUN and the other ways to hide a failure', () => {
  assert.equal(swallowsFailure('run apt-get install -y x || exit 0'), true);
  assert.equal(swallowsFailure('RUN make || true'), true);
  assert.equal(swallowsFailure('run make || :'), true);
  assert.equal(swallowsFailure('RUN make || echo failed'), true);
  assert.equal(swallowsFailure('RUN make; true'), true);
  assert.equal(swallowsFailure('RUN pnpm install --frozen-lockfile'), false);
});

test('the runtime node_modules come from a production-only stage that is checked', () => {
  const stage = dockerfile.split(/^(?=FROM )/m).find((part) => /^FROM .+ AS prod-deps$/m.test(part));
  assert.ok(stage, 'there is no prod-deps stage');
  assert.match(stage, /pnpm install --frozen-lockfile --prod /);
  assert.match(stage, /node check-prod-deps\.mjs/);
  const copies = instructions.filter((line) => line.startsWith('COPY') && /\/node_modules /.test(line));
  assert.ok(copies.length > 0);
  for (const line of copies) assert.match(line, /--from=prod-deps /);
});

/** A fake installation: the manifests and the package directories of the pnpm store. */
function check(storeEntries) {
  const dir = mkdtempSync(join(tmpdir(), 'home-erp-prod-deps-'));
  try {
    mkdirSync(join(dir, 'apps/api'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ devDependencies: { eslint: '1', typescript: '1' } }));
    writeFileSync(
      join(dir, 'apps/api/package.json'),
      JSON.stringify({ dependencies: { prisma: '1' }, devDependencies: { vitest: '1', '@nestjs/cli': '1' } }),
    );
    for (const entry of storeEntries) mkdirSync(join(dir, 'node_modules/.pnpm', entry), { recursive: true });
    return spawnSync(process.execPath, [join(root, 'deploy/check-prod-deps.mjs')], { cwd: dir, encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the check accepts production dependencies', () => {
  // typescript is the one declared exception: an optional peer of Prisma.
  const result = check(['prisma@6.0.0', '@prisma+client@6.0.0', 'eslint-scope@8.0.0', 'typescript@5.0.0']);
  assert.equal(result.status, 0, result.stderr);
});

test('the check fails on a development dependency, scoped or not', () => {
  const result = check(['prisma@6.0.0', 'vitest@3.0.0_x', '@nestjs+cli@11.0.0']);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /@nestjs\/cli, vitest/);
});

test('the check fails when there is no installation to look at', () => {
  const result = check([]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /nothing was checked/);
});
