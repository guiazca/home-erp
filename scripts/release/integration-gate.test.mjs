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
const lines = (file) =>
  readFileSync(join(ROOT, file), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'));

/** The text of one job of a workflow: from its key to the next job. */
function job(file, name) {
  const all = lines(file);
  const from = all.indexOf(`  ${name}:`);
  assert.ok(from >= 0, `${file} has a job ${name}`);
  const to = all.findIndex((l, i) => i > from && /^  \S/.test(l));
  return all.slice(from, to < 0 ? undefined : to).join('\n');
}

// The same script, optionally with the shard of the matrix (ci.yml runs four shards in parallel).
const CALL = /^\s*(- )?run: bash scripts\/ci-integration\.sh( "\$\{\{ matrix\.shard \}\}")?$/m;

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
  const order = ['prisma migrate deploy', 'prisma migrate diff', '--exit-code', 'TEST_DATABASE_URL="$URL" pnpm test:integration'].map((s) =>
    body.indexOf(s),
  );
  assert.ok(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    JSON.stringify(order),
  );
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

// A job-level condition or tolerance would publish after a failed verification
// without touching any step.
test('no job of the release tolerates a failure or runs regardless of one', () => {
  assert.doesNotMatch(lines('.github/workflows/release.yml').join('\n'), /continue-on-error/);
  for (const name of ['verify', 'publish', 'release']) {
    assert.doesNotMatch(job('.github/workflows/release.yml', name), /^    if:/m, name);
  }
});

test('the release verification has a time limit, so a hung test cannot block the release queue', () => {
  assert.match(job('.github/workflows/release.yml', 'verify'), /^    timeout-minutes: [1-9]\d?$/m);
});

/** Runs the real script with `docker` and `pnpm` replaced; `fail` is the command that exits 1. */
function runGate(fail = '') {
  const dir = mkdtempSync(join(tmpdir(), 'gate-run-'));
  try {
    const calls = join(dir, 'calls');
    for (const name of ['docker', 'pnpm']) {
      writeFileSync(
        join(dir, name),
        `#!/usr/bin/env bash\necho "${name} $*" >> ${JSON.stringify(calls)}\n[[ -n "$FAIL" && "${name} $*" == *"$FAIL"* ]] && exit 1\nexit 0\n`,
      );
      chmodSync(join(dir, name), 0o755);
    }
    const env = { ...process.env, PATH: `${dir}:/usr/bin:/bin`, GITHUB_ACTIONS: 'true', CI: 'true', FAIL: fail };
    const result = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8', timeout: 30_000 });
    return { status: result.status, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const STEPS = ['migrate deploy', 'migrate diff', 'pnpm test:integration'];

test('the gate succeeds only after running every step', () => {
  const { status, calls } = runGate();
  assert.equal(status, 0, calls);
  for (const step of STEPS) assert.ok(calls.includes(step), `${step} ran`);
});

for (const [fail, mustNotRun] of [
  ['docker run', STEPS],
  ['migrate deploy', STEPS.slice(1)],
  ['migrate diff', STEPS.slice(2)],
  ['pnpm test:integration', []],
]) {
  test(`the gate fails, and goes no further, when «${fail}» fails`, () => {
    const { status, calls } = runGate(fail);
    assert.notEqual(status, 0, calls);
    for (const step of mustNotRun) assert.ok(!calls.includes(step), `${step} must not run`);
  });
}
