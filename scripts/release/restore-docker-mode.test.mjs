// L10-02: no restore check may pass in docker mode without verifying anything. The
// compatibility check exists only in direct mode, so calling it there must fail, and the
// rehearsal of a set (which protects it from retention) must refuse to run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'scripts', 'lib.sh');

test('docker mode: run_compat fails instead of reporting a compatible set', () => {
  const r = spawnSync('bash', ['-c', `source "${LIB}"; run_compat`], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME_ERP_MODE: 'docker' },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /a verificação só existe no modo direto/);
});
