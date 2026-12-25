// Senior review L01-01: the check that keeps version tags immutable read every error of the
// registry as "the tag does not exist", and the release went on to overwrite it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const SCRIPT = join(ROOT, 'scripts/release/refuse-existing-tags.sh');
const REPO = 'example/app';
const FREE = { status: 1, output: 'ERROR: docker.io/example/app:TAG: not found' };

/** Runs the real script with a `docker` that answers each tag as told. */
function run(answers, tags = Object.keys(answers)) {
  const dir = mkdtempSync(join(tmpdir(), 'tags-'));
  try {
    const cases = Object.entries(answers).map(
      ([tag, { status, output }]) => `  ${REPO}:${tag}) printf '%s\\n' '${output.replaceAll('TAG', tag)}' >&2; exit ${status} ;;`,
    );
    writeFileSync(
      join(dir, 'docker'),
      `#!/usr/bin/env bash\n[[ "$1 $2 $3" == "buildx imagetools inspect" ]] || exit 99\ncase "$4" in\n${cases.join('\n')}\nesac\nexit 98\n`,
    );
    chmodSync(join(dir, 'docker'), 0o755);
    return spawnSync('bash', [SCRIPT, REPO, ...tags], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('goes on when the registry says that no tag exists', () => {
  const r = run({ 'api-1.0.0': FREE, 'web-1.0.0': FREE });
  assert.equal(r.status, 0, r.stderr);
});

test('refuses when any of the tags exists, the last one included', () => {
  const r = run({ 'api-1.0.0': FREE, 'web-1.0.0': { status: 0, output: 'Name: docker.io/example/app:web-1.0.0' } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /example\/app:web-1\.0\.0 já existe/);
});

test('refuses when the registry does not answer the question', () => {
  for (const output of [
    'ERROR: failed to authorize: failed to fetch oauth token: 401 Unauthorized',
    'ERROR: toomanyrequests: You have reached your pull rate limit',
    'ERROR: failed to do request: Head "https://registry-1.docker.io/v2/": dial tcp: lookup registry-1.docker.io: no such host',
    'ERROR: unexpected status from HEAD request: 503 Service Unavailable',
    'ERROR: docker.io/example/app:another-tag: not found',
    'docker: command not found',
    '',
  ]) {
    const r = run({ 'api-1.0.0': { status: 1, output } });
    assert.equal(r.status, 1, output);
    assert.match(r.stderr, /Não foi possível confirmar/, output);
  }
});

test('refuses to run without tags, which would check nothing', () => {
  assert.notEqual(run({}, []).status, 0);
});

test('the release runs it for the three version tags, before it builds or pushes anything', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8');
  const call = 'run: bash scripts/release/refuse-existing-tags.sh "$IMAGE_REPO" "api-$VERSION" "web-$VERSION" "backup-agent-$VERSION"';
  const at = workflow.indexOf(call);
  assert.ok(at > 0);
  assert.ok(at < workflow.indexOf('docker/build-push-action@'));
  assert.doesNotMatch(workflow, /imagetools inspect .*\/dev\/null/);
});
