// Regression guard for the login throttle bypass: a proxy configuration must
// never pass the client's own X-Forwarded-For on to the API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

// BKP-005: the rule must not pick the login by its path. The proxy and the API
// need not agree on what the path is, so a limit chosen by path can be missed.
// What nginx really does with it is tested by scripts/test-login-mitigation.mjs.
for (const file of ['deploy/mitigations/xff-0.3.0/nginx.conf', 'deploy/mitigations/sec-001-0.3.0/nginx.conf']) {
  test(`${file} admits one non-read per client at a time, without reading the path`, () => {
    const lines = readFileSync(join(ROOT, file), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    const text = lines.join('\n');
    assert.match(text, /map \$request_method \$erp_write_client \{\ndefault \$binary_remote_addr;\nGET +"";\nHEAD +"";\nOPTIONS +"";\n\}/);
    assert.deepEqual(
      lines.filter((l) => l.startsWith('limit_conn')),
      ['limit_conn_zone $erp_write_client zone=erp_write:1m;', 'limit_conn erp_write 1;', 'limit_conn_status 429;'],
    );
    // Said once, and never switched off again further in.
    assert.deepEqual(
      lines.filter((l) => l.startsWith('proxy_ignore_client_abort')),
      ['proxy_ignore_client_abort on;'],
    );
    // The place is freed after this long without an answer, whatever the API is still doing.
    assert.deepEqual(
      lines.filter((l) => l.startsWith('proxy_read_timeout')),
      ['proxy_read_timeout 300s;'],
    );
    // The 0.3.0 web app reads every answer as JSON.
    assert.ok(lines.includes('error_page 429 = @erp_busy;'));
    assert.ok(!lines.some((l) => l.startsWith('proxy_intercept_errors')));
    // The limit and the abort rule sit directly inside `server`, so every location inherits them.
    let depth = 0;
    for (const line of lines) {
      if (line === 'limit_conn erp_write 1;' || line === 'proxy_ignore_client_abort on;') assert.equal(depth, 1, line);
      depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
    }
    // No location is chosen by anything that looks like the login.
    assert.deepEqual(
      lines.filter((l) => l.startsWith('location') && /login|auth|~/.test(l)),
      [],
    );
  });
}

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
  assert.deepEqual(
    contained.filter((line) => line !== RULE),
    base,
  );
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

// The running proxy says which rule it loaded, and verify.sh asks. The mark is
// only worth something if it changes whenever the rule does: this fails on any
// change to the rule's lines until the version below and in the files moves.
const WRITE_RULE = { version: 2, digest: '4c75977c215a7de3' };
for (const file of ['deploy/mitigations/xff-0.3.0/nginx.conf', 'deploy/mitigations/sec-001-0.3.0/nginx.conf']) {
  test(`${file} says which version of the write rule it carries`, () => {
    const lines = directivesOf(file);
    const start = lines.indexOf('map $request_method $erp_write_client {');
    const rule = [
      ...lines.slice(start, lines.indexOf('}', start) + 1),
      ...lines.filter((l) => /^(limit_conn|proxy_ignore_client_abort|proxy_read_timeout|error_page)/.test(l)),
    ].join('\n');
    assert.equal(createHash('sha256').update(rule).digest('hex').slice(0, 16), WRITE_RULE.digest, 'the rule changed: raise the version');
    assert.ok(lines.includes(`return 200 "erp-write-rule ${WRITE_RULE.version}\\n";`));
    assert.match(
      readFileSync(join(ROOT, 'deploy/mitigations/xff-0.3.0/verify.sh'), 'utf8'),
      new RegExp(`erp-write-rule ${WRITE_RULE.version}(?!\\d)`),
    );
  });
}

// XCR-001 again: whoever replaces the mitigation file must recreate `web`, or nginx
// keeps running the previous rule.
test('the login mitigation procedure recreates web', () => {
  const doc = readFileSync(join(ROOT, 'docs/operations/20-mitigacao-login-0.3.0.md'), 'utf8');
  const applies = doc.split('\n').filter((line) => /xff-0\.3\.0\/compose\.yaml up\b/.test(line));
  assert.ok(applies.length > 0, 'the document gives the command that applies the override');
  for (const line of applies) assert.match(line, / up -d --no-deps web\b/);
});

// nginx has no MIME type for .webmanifest: without its own location the file goes out as
// application/octet-stream with `nosniff`, or as the index page if it is missing.
test('deploy/nginx.conf serves the web app manifest with its type, uncached', () => {
  const lines = directivesOf('deploy/nginx.conf');
  const block = (location) => {
    const start = lines.indexOf(location);
    assert.notEqual(start, -1, location);
    return lines.slice(start + 1, lines.indexOf('}', start));
  };
  const manifest = [
    'include /etc/nginx/security-headers.conf;',
    'types { }',
    'default_type application/manifest+json;',
    'add_header Cache-Control "no-cache" always;',
  ];
  assert.deepEqual(block('location = /manifest.webmanifest {'), manifest);
  // One per module app. nginx takes the first expression that matches: this one goes before the pages.
  const own = 'location ~ ^/app/[a-z-]+/manifest\\.webmanifest$ {';
  const pages = 'location ~ ^/app/([a-z-]+)/ {';
  assert.deepEqual(block(own), [...manifest, 'try_files $uri =404;']);
  assert.ok(block(pages).includes('try_files $uri /app/$1/index.html /index.html;'));
  assert.ok(lines.indexOf(own) < lines.indexOf(pages));
});

// The API accepts attachments up to MAX_ATTACHMENT_BYTES. A smaller limit here refuses them
// first, with a page the app cannot explain: a phone photo of an invoice passes 2 MB.
test('deploy/nginx.conf lets through the largest file the API accepts, and only on the file routes', () => {
  const text = readFileSync(join(ROOT, 'deploy/nginx.conf'), 'utf8');
  const source = readFileSync(join(ROOT, 'apps/api/src/platform/attachments/attachment-types.ts'), 'utf8');
  const megabytes = Number(/MAX_ATTACHMENT_BYTES = (\d+) \* 1024 \* 1024/.exec(source)[1]);
  const [, pattern, body] = /location ~ (\^\/api\S+) \{\n([\s\S]*?)\n  \}/.exec(text);
  assert.ok(Number(/client_max_body_size (\d+)m;/.exec(body)[1]) > megabytes);
  const route = new RegExp(pattern);
  const id = '00000000-0000-4000-8000-000000000001';
  for (const path of [`warranties/products/${id}/invoice`, `contracts/${id}/attachments`, `bills/${id}/attachments`]) {
    assert.match(`/api/v1/finance/${path}`, route);
  }
  for (const path of ['auth/login', 'finance/transactions', 'finance/warranties/products']) assert.doesNotMatch(`/api/v1/${path}`, route);
  // The same headers as the rest of the API: the connecting address is replaced, never passed on.
  const general = /location \/api\/ \{\n([\s\S]*?)\n  \}/.exec(text)[1];
  const headers = (block) => block.match(/proxy_set_header .*;/g).sort();
  assert.deepEqual(headers(body), headers(general));
});
