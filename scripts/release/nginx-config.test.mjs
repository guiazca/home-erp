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

// SEC-001 (QA-001): defence in front of the API. The web client never compresses
// request bodies, so the proxy refuses every request that states an encoding,
// whatever the route. The comparison with "" is deliberate: a bare
// `if ($variable)` is false in nginx for the string "0" as well (XSEC-007), so
// `Content-Encoding: 0` went through.
const RULE = 'if ($http_content_encoding != "") { return 415; }';
const directivesOf = (file) =>
  readFileSync(join(ROOT, file), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

for (const file of ['deploy/nginx.conf', 'deploy/mitigations/sec-001-0.3.0/nginx.conf']) {
  test(`${file} refuses compressed request bodies for the whole server`, () => {
    let depth = 0;
    const levels = [];
    for (const line of directivesOf(file)) {
      if (line === RULE) levels.push(depth);
      else depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
    }
    // Exactly once, directly inside `server`: inside a location it would not cover the others.
    assert.deepEqual(levels, [1]);
  });
}

test('the 0.3.0 containment is the login mitigation plus that one rule, nothing else', () => {
  const base = directivesOf('deploy/mitigations/xff-0.3.0/nginx.conf');
  const contained = directivesOf('deploy/mitigations/sec-001-0.3.0/nginx.conf');
  assert.deepEqual(contained.filter((line) => line !== RULE), base);
});

// XCR-001: nginx reads its configuration when the container starts, and Compose
// does not recreate a container just because a mounted file changed. A plain
// `up` therefore keeps the previous rule running after the file is replaced.
test('the SEC-001 containment procedure recreates web and checks the running rule', () => {
  const doc = readFileSync(join(ROOT, 'docs/operations/24-contencao-sec-001.md'), 'utf8');
  const applies = doc.split('\n').filter((line) => /sec-001-0\.3\.0\/compose\.yaml up\b/.test(line));
  assert.ok(applies.length > 0, 'the document gives the command that applies the override');
  for (const line of applies) assert.match(line, / up -d --force-recreate --no-deps web\b/);
  // A check of the file on disk cannot tell which rule nginx is running.
  assert.match(doc, /-H 'Content-Encoding: 0' http:\/\/<endereço do ERP>\/healthz/);
});
