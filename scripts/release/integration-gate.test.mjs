// TST-011: nothing may be published without the PostgreSQL integration tests, the
// migrations and the schema drift check on the very commit being published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const SCRIPT = join(ROOT, 'scripts/ci-integration.sh');
const lines = (file) => readFileSync(join(ROOT, file), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#'));

/** The text of one job of a workflow: from its key to the next job. */
function job(file, name) {
  const all = lines(file);
  const from = all.indexOf(`  ${name}:`);
  assert.ok(from >= 0, `${file} has a job ${name}`);
  const to = all.findIndex((l, i) => i > from && /^  \S/.test(l));
  return all.slice(from, to < 0 ? undefined : to).join('\n');
}

const CALL = /^\s*(- )?run: bash scripts\/ci-integration\.sh$/m;

test('the release verification runs the integration gate, unconditionally and without ignoring failures', () => {
  const verify = job('.github/workflows/release.yml', 'verify');
  assert.match(verify, CALL);
  const step = verify.split(/\n(?=      - )/).find((s) => CALL.test(s));
  assert.doesNotMatch(step, /^\s*(- )?if:|continue-on-error/m);
});

test('nothing is published unless that verification passed', () => {
  assert.match(job('.github/workflows/release.yml', 'publish'), /^    needs: verify$/m);
  assert.match(job('.github/workflows/release.yml', 'release'), /^    needs: \[verify, publish\]$/m);
  for (const name of ['publish', 'release']) assert.doesNotMatch(job('.github/workflows/release.yml', name), /always\(\)|!cancelled\(\)/);
});

test('CI runs the same gate, so the two cannot drift apart', () => {
  assert.match(lines('.github/workflows/ci.yml').join('\n'), CALL);
});

test('the gate applies the migrations, checks the drift and runs the integration tests, stopping at the first failure', () => {
  const body = lines('scripts/ci-integration.sh').join('\n');
  assert.match(body, /^set -euo pipefail$/m);
  const order = ['prisma migrate deploy', 'prisma migrate diff', '--exit-code', 'TEST_DATABASE_URL="$URL" pnpm test:integration'].map((s) => body.indexOf(s));
  assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), JSON.stringify(order));
  assert.doesNotMatch(body, /\|\| true/);
});

// It starts a PostgreSQL that trusts every connection: only for a CI runner.
test('the gate refuses to run outside GitHub Actions, before touching Docker', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  try {
    const used = join(dir, 'docker-was-called');
    writeFileSync(join(dir, 'docker'), `#!/usr/bin/env bash\ntouch ${JSON.stringify(used)}\nexit 1\n`);
    chmodSync(join(dir, 'docker'), 0o755);
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
    delete env.GITHUB_ACTIONS;
    const result = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8', timeout: 30_000 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /só corre no GitHub Actions/);
    assert.equal(existsSync(used), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
