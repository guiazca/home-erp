// CON-017: the isolated restore must wait for the final PostgreSQL server, which
// listens on TCP. During initialisation a temporary server answers only on its
// Unix socket, so a readiness check over the socket can succeed too early.
// Tests drive wait_pg_ready from deploy/scripts/lib.sh against a fake `docker`
// that behaves like that: it answers pg_isready only when asked over TCP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'scripts', 'lib.sh');

// mode: 'tcp' = ready only over TCP; 'socket' = ready over the socket only;
// 'never' = never ready. `sleep` is stubbed so that waiting costs nothing.
function run(mode) {
  const bin = mkdtempSync(join(tmpdir(), 'readiness-'));
  const calls = join(bin, 'calls.log');
  writeFileSync(
    join(bin, 'docker'),
    `#!/usr/bin/env bash
echo "$*" >> "${calls}"
case "$*" in
  *"pg_isready"*"-h 127.0.0.1"*) [[ "${mode}" == tcp ]] && exit 0 ;;
  *"pg_isready"*) [[ "${mode}" == socket ]] && exit 0 ;;
esac
exit 1
`,
  );
  writeFileSync(join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(join(bin, 'docker'), 0o755);
  chmodSync(join(bin, 'sleep'), 0o755);
  const result = spawnSync('bash', ['-c', `source "${LIB}"; wait_pg_ready home-erp-restore-test`], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  const log = execFileSync('bash', ['-c', `cat "${calls}" 2>/dev/null || true`], { encoding: 'utf8' });
  rmSync(bin, { recursive: true, force: true });
  return { status: result.status, stderr: result.stderr, log };
}

test('readiness is checked over TCP and succeeds once the final server answers', () => {
  const r = run('tcp');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.log, /pg_isready -h 127\.0\.0\.1/);
});

// The function must reach the TCP check and give up after its 30 attempts with
// status 1. A different non-zero status (missing lib, unset variable) is a failure here.
const tcpAttempts = (log) => log.split('\n').filter((line) => /pg_isready -h 127\.0\.0\.1/.test(line)).length;

test('a socket-only answer (temporary init server) does not count as ready', () => {
  const r = run('socket');
  assert.equal(r.status, 1, r.stderr);
  assert.equal(tcpAttempts(r.log), 30, 'every attempt was made over TCP');
});

test('a server that never becomes ready fails the restore instead of continuing', () => {
  const r = run('never');
  assert.equal(r.status, 1, r.stderr);
  assert.equal(tcpAttempts(r.log), 30, 'every attempt was made over TCP');
});
