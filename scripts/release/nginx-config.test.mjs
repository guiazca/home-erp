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
    const forwarded = directives.filter((line) => /X-Forwarded-For/i.test(line));
    // One per proxied location, and every one of them the replacing form.
    assert.equal(forwarded.length, directives.filter((line) => line.startsWith('proxy_pass ')).length);
    assert.ok(forwarded.length > 0);
    for (const line of forwarded) assert.equal(line, 'proxy_set_header X-Forwarded-For $remote_addr;');
    assert.ok(!directives.some((line) => line.includes('$proxy_add_x_forwarded_for')));
  });
}

test('the 0.3.0 mitigation lets one login at a time through, whatever the path spelling', () => {
  const conf = readFileSync(join(ROOT, 'deploy/mitigations/xff-0.3.0/nginx.conf'), 'utf8');
  const login = /location ~\* \^\/api\/v1\/auth\/login\/\?\$ \{([^}]*)\}/.exec(conf);
  assert.ok(login, 'case-insensitive login location with optional trailing slash');
  assert.match(login[1], /limit_conn erp_login 1;/);
  assert.match(conf, /^limit_conn_zone \$binary_remote_addr zone=erp_login:/m);
});
