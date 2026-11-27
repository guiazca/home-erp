// Mutates a COPY of the reviewed tree and runs the proxy-config test with node --test.
// Usage: node mutate-test.mjs <ref-copy-dir> <work-dir>
import { cpSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [src, work] = process.argv.slice(2);
const NEW = 'if ($http_content_encoding != "") { return 415; }';
const OLD = 'if ($http_content_encoding) { return 415; }';
const P = 'deploy/nginx.conf';
const M = 'deploy/mitigations/sec-001-0.3.0/nginx.conf';
const sub = (a, b) => (t) => { if (!t.includes(a)) throw new Error('anchor missing: ' + a); return t.replace(a, b); };
const both = (f) => ({ [P]: f, [M]: f });
const intoApi = (t) => sub('  location /api/ {\n', '  location /api/ {\n    ' + NEW + '\n')(t.replace('  ' + NEW + '\n', ''));

const mutations = {
  'M0 control (no change)': {},
  'M1 rule removed, product': { [P]: sub(NEW, '') },
  'M2 rule removed, mitigation': { [M]: sub(NEW, '') },
  'M3 old form, product': { [P]: sub(NEW, OLD) },
  'M4 old form, mitigation': { [M]: sub(NEW, OLD) },
  'M5 old form, both': both(sub(NEW, OLD)),
  'M6 rule commented out, product': { [P]: sub(NEW, '# ' + NEW) },
  'M7 rule moved into location /api/, product': { [P]: intoApi },
  'M8 rule moved into location /api/, mitigation': { [M]: intoApi },
  'M9 rule duplicated, product': { [P]: sub(NEW, NEW + '\n  ' + NEW) },
  'M10 status 415 -> 200, product': { [P]: sub('return 415;', 'return 200;') },
  'M11 second server without the rule, product': {
    [P]: (t) => t + '\nserver {\n  listen 8081;\n  location /api/ {\n    proxy_set_header X-Forwarded-For $remote_addr;\n    proxy_pass http://api:3333;\n  }\n}\n',
  },
  'M12 server-level "rewrite ... break" before the rule, product': {
    [P]: sub('  ' + NEW, '  rewrite ^/(.*)$ /$1 break;\n  ' + NEW),
  },
};

const results = [];
for (const [name, files] of Object.entries(mutations)) {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  for (const d of ['deploy', 'scripts']) cpSync(join(src, d), join(work, d), { recursive: true });
  for (const [f, fn] of Object.entries(files)) writeFileSync(join(work, f), fn(readFileSync(join(work, f), 'utf8')));
  const r = spawnSync('node', ['--test', '--test-reporter=tap', join(work, 'scripts/release/nginx-config.test.mjs')], { encoding: 'utf8', timeout: 60_000 });
  const failed = r.stdout.split('\n').filter((l) => l.startsWith('not ok')).map((l) => l.replace(/^not ok \d+ - /, ''));
  results.push({ name, exit: r.status, detected: r.status !== 0, failed });
}
rmSync(work, { recursive: true, force: true });
console.log(JSON.stringify(results, null, 1));
