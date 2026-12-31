// The release may already exist, when the owner created the tag on github.com from a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

/** Runs the script with a stand-in for `gh` that records its calls. */
function publish(channel, { exists, failOn = 'none' }) {
  const dir = mkdtempSync(join(tmpdir(), 'publish-release-'));
  try {
    const log = join(dir, 'calls');
    writeFileSync(log, '');
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env bash\n[[ "$2" == view ]] && exit ${exists ? 0 : 1}\necho "$*" >> "${log}"\n[[ "$2" != ${failOn} ]]\n`,
    );
    chmodSync(join(dir, 'gh'), 0o755);
    const r = spawnSync('bash', [join(ROOT, 'scripts/release/publish-release.sh'), '9.8.7', channel, 'out'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    });
    return { status: r.status, calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const files = 'out/manifest.json out/manifest.json.sha256';
const common = '--verify-tag --title Home ERP 9.8.7 --notes-file out/notes.md';

test('creates the release when there is none', () => {
  assert.deepEqual(publish('stable', { exists: false }), {
    status: 0,
    calls: [`release create v9.8.7 --prerelease=false --latest ${common} ${files}`],
  });
  assert.deepEqual(publish('beta', { exists: false }).calls, [`release create v9.8.7 --prerelease --latest=false ${common} ${files}`]);
});

test('completes a release that the owner already published, files first', () => {
  assert.deepEqual(publish('stable', { exists: true }), {
    status: 0,
    calls: [`release upload v9.8.7 ${files} --clobber`, `release edit v9.8.7 --prerelease=false --latest ${common}`],
  });
});

test('stops without making it final when the files are not attached, or the channel is unknown', () => {
  const failed = publish('stable', { exists: true, failOn: 'upload' });
  assert.notEqual(failed.status, 0);
  assert.equal(failed.calls.length, 1);
  assert.deepEqual(publish('development', { exists: false }), { status: 1, calls: [] });
});
