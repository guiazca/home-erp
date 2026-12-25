// L09-01: the postgres container gets only its own variables, never the API's env file.
// L09-02: the 0.3.0 mitigation overrides say they apply to 0.3.0 only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const compose = readFileSync(join(ROOT, 'deploy/compose.prod.yaml'), 'utf8');
const block = (name) => {
  const start = compose.indexOf(`\n  ${name}:`);
  assert.ok(start >= 0, `service ${name}`);
  // The block ends at the next service: a line indented by exactly two spaces.
  const rest = compose.slice(start + 1);
  const next = rest.search(/\n {2}\S/);
  return compose.slice(start, next === -1 ? undefined : start + 1 + next);
};

test('postgres reads its own env file, not the API env file', () => {
  const pg = block('postgres');
  assert.match(pg, /env_file: \$\{POSTGRES_ENV_FILE:-\.env\.postgres\}/);
  assert.doesNotMatch(pg, /ENV_FILE:-\.env\}/);
});

test('the 0.3.0 mitigation overrides say they apply to 0.3.0 only', () => {
  for (const p of ['deploy/mitigations/sec-001-0.3.0/nginx.conf', 'deploy/mitigations/xff-0.3.0/nginx.conf']) {
    assert.match(readFileSync(join(ROOT, p), 'utf8').slice(0, 400), /APLICA-SE SÓ À 0\.3\.0/, p);
  }
});
