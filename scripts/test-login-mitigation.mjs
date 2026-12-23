#!/usr/bin/env node
// What the 0.3.0 login mitigation guarantees (QA-001 BKP-005): at most ONE
// request that is not a read, per client address, reaches the API at a time,
// WHATEVER its path. 0.3.0 checks the login limit, then waits, then counts, so
// one login at a time is what makes its limit hold. A rule that picks the login
// by its path does not give that: the proxy and the API need not agree on what
// the path is. So the rule must not read the path at all, and this test never
// has to guess spellings: every request below is an ordinary one.
//
//   node scripts/test-login-mitigation.mjs
//
// Needs Docker. Runs the real nginx image of the web container with each of the
// mitigation files, in front of a stand-in API that records what reaches it at
// the same time. Everything it creates is named home-erp-test-mit* and removed.
// MITIGATIONS=<dir> tests another copy of deploy/mitigations (to see it fail).
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChecker } from './lib/client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MITIGATIONS = process.env.MITIGATIONS ?? path.join(ROOT, 'deploy/mitigations');
const NGINX = process.env.NGINX_IMAGE ?? 'nginxinc/nginx-unprivileged:1.28-bookworm';
const NODE = process.env.NODE_IMAGE ?? 'node:22-bookworm-slim';
const RUN = `home-erp-test-mit${process.pid}`;
const NET = `${RUN}-net`;
const { check, section, done } = createChecker('0.3.0 login mitigation (real nginx, stand-in API)');
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const quiet = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The stand-in keeps the shape of the 0.3.0 defect: it looks at the count, waits,
// and only then counts.
const STAND_IN = `
const http = require('node:http');
const READS = ['GET', 'HEAD', 'OPTIONS'];
let writes = 0, reads = 0, maxWrites = 0, maxReads = 0, evaluated = 0;
const failures = new Map();
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/api/v1/__stats') {
    const body = JSON.stringify({ maxWrites, maxReads, evaluated, writes });
    maxWrites = writes; maxReads = reads; evaluated = 0;
    res.end(body); return;
  }
  const isRead = READS.includes(req.method);
  if (isRead) { reads++; maxReads = Math.max(maxReads, reads); } else { writes++; maxWrites = Math.max(maxWrites, writes); }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const login = req.method === 'POST' && url === '/api/v1/auth/login';
    const email = login ? (() => { try { return JSON.parse(body).email; } catch { return ''; } })() : '';
    const blocked = login && (failures.get(email) ?? 0) >= 8;
    setTimeout(() => {
      if (isRead) reads--; else writes--;
      let status = 404;
      if (login && blocked) status = 429;
      else if (login) { failures.set(email, (failures.get(email) ?? 0) + 1); evaluated++; status = 401; }
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end('{}');
    }, url.endsWith('/slow') ? 3000 : 300);
  });
}).listen(3333, '0.0.0.0');
`;

/** Status, headers and body: what the web app of 0.3.0 gets. */
function answer(base, method, route, body) {
  return new Promise((resolve) => {
    const req = http.request(
      `${base}${route}`,
      { method, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, agent: false },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      },
    );
    req.on('error', () => resolve({ status: 0, headers: {}, text: '' }));
    req.end(body);
  });
}

function request(base, method, route, { body, headers = {}, abortAfter } = {}) {
  return new Promise((resolve) => {
    const req = http.request(
      `${base}${route}`,
      {
        method,
        headers: { 'Content-Type': 'application/json', ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers },
        agent: false,
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      },
    );
    req.on('error', () => resolve(0));
    if (abortAfter) setTimeout(() => req.destroy(), abortAfter);
    req.end(body);
  });
}

async function stats(base) {
  return new Promise((resolve, reject) => {
    http
      .get(`${base}/api/v1/__stats`, { agent: false }, (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve(JSON.parse(text)));
      })
      .on('error', reject);
  });
}

const burst = (n, make) => Promise.all(Array.from({ length: n }, (_, i) => make(i)));
const login = (email) => JSON.stringify({ email, password: 'fake-wrong-password' });
const only = (statuses, allowed) => statuses.filter((s) => !allowed.includes(s));

async function against(mitigation) {
  const nginx = `${RUN}-${mitigation}`;
  docker(
    'run',
    '-d',
    '--name',
    nginx,
    '--network',
    NET,
    '-p',
    '127.0.0.1::8080',
    '-v',
    `${path.join(MITIGATIONS, mitigation, 'nginx.conf')}:/etc/nginx/conf.d/default.conf:ro`,
    '-v',
    `${path.join(ROOT, 'deploy/security-headers.conf')}:/etc/nginx/security-headers.conf:ro`,
    NGINX,
  );
  const base = `http://${docker('port', nginx, '8080/tcp').split('\n')[0]}`;
  for (let i = 0; ; i++) {
    if ((await request(base, 'GET', '/healthz')) === 200) break;
    if (i > 100) throw new Error(`nginx did not start: ${quiet('logs', nginx).stderr}`);
    await sleep(200);
  }
  // nginx frees a place a moment after the API has answered, so a request sent
  // with no pause at all may still be refused: wait it out between cases.
  const settle = async () => {
    while ((await stats(base)).writes > 0) await sleep(200);
    await sleep(300);
    await stats(base);
  };

  section(`${mitigation}: the login in a burst`);
  await settle();
  const logins = await burst(20, () => request(base, 'POST', '/api/v1/auth/login', { body: login('burst@example.test') }));
  let s = await stats(base);
  check('never two at the API at the same time', 1, s.maxWrites);
  check('the others are refused by the proxy', [], only(logins, [401, 429]));
  check('at most the 8 attempts of the limit are evaluated', true, s.evaluated <= 8 && s.evaluated >= 1);

  section(`${mitigation}: writes on different paths and with different methods share the same single place`);
  await settle();
  // All of them passed on to the API: one answered by nginx itself could win the
  // place and leave none at the API, which made this check fail now and then.
  const routes = [
    '/api/v1/auth/login',
    '/api/v1/auth/logout',
    '/api/v1/finance/transactions/expense',
    '/api/v1/finance/imports',
    '/api/v1/there-is-no-such-route',
    '/api/v1/finance/accounts',
  ];
  const methods = ['POST', 'PUT', 'PATCH', 'DELETE', 'PROPFIND'];
  const mixed = await burst(30, (i) =>
    request(base, methods[i % methods.length], routes[i % routes.length], { body: login('mixed@example.test') }),
  );
  s = await stats(base);
  check('never two writes at the API at the same time', 1, s.maxWrites);
  check('and some are refused', true, mixed.includes(429));

  section(`${mitigation}: a client that gives up does not free the place early`);
  await settle();
  const gaveUp = request(base, 'POST', '/api/v1/slow', { body: '{}', abortAfter: 300 });
  await gaveUp;
  await sleep(500);
  const next = await request(base, 'POST', '/api/v1/auth/logout', { body: '{}' });
  s = await stats(base);
  check('while the API still works on the abandoned write, the next one is refused', [429, 1], [next, s.maxWrites]);
  await sleep(3000);
  check('once it ends, the next one passes', 404, await request(base, 'POST', '/api/v1/auth/logout', { body: '{}' }));

  section(`${mitigation}: a refusal the 0.3.0 web app can show`);
  await settle();
  const busy = request(base, 'POST', '/api/v1/slow', { body: '{}' });
  await sleep(400);
  const refused = await answer(base, 'POST', '/api/v1/finance/transactions/expense', '{}');
  await busy;
  let problem = null;
  try {
    problem = JSON.parse(refused.text);
  } catch {
    /* the web app of 0.3.0 would throw here and show nothing */
  }
  check(
    'it is a 429 in the JSON the web app reads',
    [429, 429, true],
    [refused.status, problem?.status, /não foi processado/.test(problem?.detail ?? '')],
  );
  check(
    'typed as such, with the security headers',
    ['application/problem+json', 'nosniff'],
    [refused.headers['content-type'], refused.headers['x-content-type-options']],
  );
  await settle();
  for (let i = 0; i < 8; i++) {
    await request(base, 'POST', '/api/v1/auth/login', { body: login('own-limit@example.test') });
    await sleep(100);
  }
  const own = await answer(base, 'POST', '/api/v1/auth/login', login('own-limit@example.test'));
  check("the API's own 429 passes unchanged", [429, '{}'], [own.status, own.text]);

  section(`${mitigation}: ordinary use`);
  await settle();
  const reads = await burst(12, (i) => request(base, ['GET', 'HEAD', 'OPTIONS'][i % 3], '/api/v1/finance/accounts'));
  s = await stats(base);
  check('reads are never limited', [], only(reads, [404]));
  check('and run side by side', true, s.maxReads > 1);
  const inTurn = [];
  for (let i = 0; i < 4; i++) {
    inTurn.push(await request(base, 'POST', '/api/v1/finance/transactions/expense', { body: '{}' }));
    await sleep(100);
  }
  check('writes one after the other all pass', [404, 404, 404, 404], inTurn);
  const writing = request(base, 'POST', '/api/v1/slow', { body: '{}' });
  await sleep(400);
  check('a read passes while a write is in progress', 404, await request(base, 'GET', '/api/v1/finance/accounts'));
  await writing;

  if (mitigation === 'xff-0.3.0') {
    section(`${mitigation}: verify.sh against this configuration`);
    await settle();
    const verify = spawnSync('bash', [path.join(MITIGATIONS, mitigation, 'verify.sh'), base], { encoding: 'utf8', timeout: 120_000 });
    const out = `${verify.stdout}${verify.stderr}`;
    check('says it is protected', [0, true], [verify.status, /PROTEGIDO/.test(out)]);
    if (verify.status !== 0) console.log(out);
  }
  quiet('rm', '-f', '-v', nginx);
}

/** verify.sh against a weakened copy of the login mitigation. */
async function verifyRefuses(label, weaken) {
  section(`verify.sh against ${label}`);
  const source = readFileSync(path.join(MITIGATIONS, 'xff-0.3.0/nginx.conf'), 'utf8');
  const weakened = weaken(source);
  check('the copy really differs', true, weakened !== source);
  const dir = mkdtempSync(path.join(tmpdir(), 'mit-'));
  const file = path.join(dir, 'nginx.conf');
  writeFileSync(file, weakened);
  chmodSync(dir, 0o755);
  chmodSync(file, 0o644);
  const nginx = `${RUN}-weak`;
  docker(
    'run',
    '-d',
    '--name',
    nginx,
    '--network',
    NET,
    '-p',
    '127.0.0.1::8080',
    '-v',
    `${file}:/etc/nginx/conf.d/default.conf:ro`,
    '-v',
    `${path.join(ROOT, 'deploy/security-headers.conf')}:/etc/nginx/security-headers.conf:ro`,
    NGINX,
  );
  const base = `http://${docker('port', nginx, '8080/tcp').split('\n')[0]}`;
  for (let i = 0; i < 100 && (await request(base, 'GET', '/healthz')) !== 200; i++) await sleep(200);
  const verify = spawnSync('bash', [path.join(MITIGATIONS, 'xff-0.3.0/verify.sh'), base], { encoding: 'utf8', timeout: 120_000 });
  // Exit 1 and the reason: a proxy that never started would also not be «protected».
  check(
    'says it is vulnerable, never protected',
    [false, 1, true],
    [/^PROTEGIDO/m.test(verify.stdout), verify.status, /VULNERÁVEL/.test(verify.stdout)],
  );
  quiet('rm', '-f', '-v', nginx);
  rmSync(dir, { recursive: true, force: true });
}

try {
  docker('network', 'create', NET);
  docker('run', '-d', '--name', `${RUN}-api`, '--network', NET, '--network-alias', 'api', NODE, 'node', '-e', STAND_IN);
  await sleep(1500);
  for (const mitigation of ['xff-0.3.0', 'sec-001-0.3.0']) await against(mitigation);
  await verifyRefuses('a rule that only limits POST', (conf) =>
    conf.replace('default $binary_remote_addr;', 'default "";\n  POST    $binary_remote_addr;'),
  );
  await verifyRefuses('a file that does not say which rule it is', (conf) =>
    conf.replace(/\n  location = \/erp-write-rule \{[^}]*\}\n/, '\n'),
  );
} finally {
  for (const name of docker('ps', '-a', '--filter', `name=${RUN}`, '--format', '{{.Names}}').split('\n').filter(Boolean))
    quiet('rm', '-f', '-v', name);
  quiet('network', 'rm', NET);
  const left = [
    quiet('ps', '-a', '--filter', `name=${RUN}`, '--format', '{{.Names}}').stdout.trim(),
    quiet('network', 'ls', '--filter', `name=${RUN}`, '--format', '{{.Name}}').stdout.trim(),
  ].filter(Boolean);
  console.log(left.length ? `CLEANUP INCOMPLETE: ${left.join(', ')}` : 'cleanup verified: no container or network left');
}
done();
