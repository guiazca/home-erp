// Guarda de destino dos smoke tests (scripts/lib/target-guard.*): um host remoto
// não pode receber escritas por engano.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalTarget } from '../lib/target-guard.mjs';

const LIB_SH = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'target-guard.sh');

test('local hosts are accepted without confirmation', () => {
  for (const url of ['http://127.0.0.1:3333', 'http://localhost:3333/', 'http://[::1]:3333', 'http://app.localhost:3000']) {
    assert.equal(assertLocalTarget(url, {}), url.replace(/\/+$/, ''), url);
  }
});

test('a remote host is refused, including a look-alike name', () => {
  for (const url of ['https://erp.example.com', 'http://192.168.1.20:3333', 'https://127.0.0.1.evil.example']) {
    assert.throws(() => assertLocalTarget(url, {}), /não é local/, url);
  }
});

test('a remote host is accepted only with the explicit confirmation variable', () => {
  assert.equal(assertLocalTarget('https://erp.example.com', { HOME_ERP_ALLOW_REMOTE_SMOKE: '1' }), 'https://erp.example.com');
});

test('the bash guard refuses the same hosts and accepts local ones', () => {
  const check = (url, env = {}) =>
    spawnSync('bash', ['-c', `source "${LIB_SH}"; assert_local_target "$1"`, 'x', url], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, ...env },
    });
  assert.equal(check('http://127.0.0.1:3333').status, 0);
  assert.equal(check('http://[::1]:3333').status, 0);
  const refused = check('https://erp.example.com');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /não é local/);
  assert.equal(check('https://erp.example.com', { HOME_ERP_ALLOW_REMOTE_SMOKE: '1' }).status, 0);
});
