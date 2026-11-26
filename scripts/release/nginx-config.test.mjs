// Regression guard for the login throttle bypass: a proxy configuration must
// never pass the client's own X-Forwarded-For on to the API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

for (const file of ['deploy/nginx.conf', 'deploy/mitigations/xff-0.3.0/nginx.conf']) {
  test(`${file} replaces X-Forwarded-For with the connecting address`, () => {
    const directives = readFileSync(join(ROOT, file), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => !line.startsWith('#'));
    assert.deepEqual(
      directives.filter((line) => /X-Forwarded-For/i.test(line)),
      ['proxy_set_header X-Forwarded-For $remote_addr;'],
    );
    assert.ok(!directives.some((line) => line.includes('$proxy_add_x_forwarded_for')));
  });
}
