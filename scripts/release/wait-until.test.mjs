// A release can be announced at a set moment: the images are built before, and the last step waits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const run = (...args) => {
  const started = Date.now();
  const r = spawnSync('bash', [join(ROOT, 'scripts/release/wait-until.sh'), ...args], { encoding: 'utf8', timeout: 20_000 });
  return { ...r, ms: Date.now() - started };
};
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

test('waits until the moment, and not less', () => {
  const at = Math.ceil(Date.now() / 1000) * 1000 + 2000;
  const r = run(iso(at));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Date.now() >= at);
  assert.ok(Date.now() < at + 5000);
});

test('goes on at once when the moment has passed or none is set', () => {
  for (const arg of ['2020-01-01T00:00:00Z', '']) {
    const r = run(arg);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.ms < 2000);
  }
});

test('refuses a moment without a time zone, unreadable, or too far for one job', () => {
  for (const arg of ['2027-01-01 00:00', 'amanhã', iso(Date.now() + 6 * 3600_000)]) assert.equal(run(arg).status, 1, arg);
});

test('the workflow waits last, with the images ready, just before the release', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8');
  const wait = workflow.indexOf('run: bash scripts/release/wait-until.sh "$RELEASE_NOT_BEFORE"');
  assert.ok(wait > workflow.indexOf('- name: Gerar manifesto e notas'));
  assert.ok(wait < workflow.indexOf('scripts/release/publish-release.sh "$VERSION" "$CHANNEL" out'));
});
