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
import http from 'node:http';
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

function request(base, method, route, { body, headers = {}, abortAfter } = {}) {
  return new Promise((resolve) => {
    const req = http.request(`${base}${route}`, { method, headers: { 'Content-Type': 'application/json', ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers }, agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', () => resolve(0));
    if (abortAfter) setTimeout(() => req.destroy(), abortAfter);
    req.end(body);
  });
}

async function stats(base) {
  return new Promise((resolve, reject) => {
    http.get(`${base}/api/v1/__stats`, { agent: false }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve(JSON.parse(text)));
    }).on('error', reject);
  });
}

const burst = (n, make) => Promise.all(Array.from({ length: n }, (_, i) => make(i)));
const login = (email) => JSON.stringify({ email, password: 'fake-wrong-password' });
const only = (statuses, allowed) => statuses.filter((s) => !allowed.includes(s));

async function against(mitigation) {
  const nginx = `${RUN}-${mitigation}`;
  docker('run', '-d', '--name', nginx, '--network', NET, '-p', '127.0.0.1::8080',
    '-v', `${path.join(MITIGATIONS, mitigation, 'nginx.conf')}:/etc/nginx/conf.d/default.conf:ro`,
    '-v', `${path.join(ROOT, 'deploy/security-headers.conf')}:/etc/nginx/security-headers.conf:ro`, NGINX);
  const base = `http://${docker('port', nginx, '8080/tcp').split('\n')[0]}`;
  for (let i = 0; ; i++) {
    if ((await request(base, 'GET', '/healthz')) === 200) break;
    if (i > 100) throw new Error(`nginx did not start: ${quiet('logs', nginx).stderr}`);
    await sleep(200);
  }
  const settle = async () => { while ((await stats(base)).writes > 0) await sleep(200); await stats(base); };

  section(`${mitigation}: the login in a burst`);
  await settle();
  const logins = await burst(20, () => request(base, 'POST', '/api/v1/auth/login', { body: login('burst@example.test') }));
  let s = await stats(base);
  check('never two at the API at the same time', 1, s.maxWrites);
  check('the others are refused by the proxy', [], only(logins, [401, 429]));
  check('at most the 8 attempts of the limit are evaluated', true, s.evaluated <= 8 && s.evaluated >= 1);

  section(`${mitigation}: writes on different paths and with different methods share the same single place`);
  await settle();
  const routes = ['/api/v1/auth/login', '/api/v1/auth/logout', '/api/v1/transactions/expense', '/api/v1/imports', '/api/v1/there-is-no-such-route', '/'];
  const methods = ['POST', 'PUT', 'PATCH', 'DELETE', 'PROPFIND'];
  const mixed = await burst(30, (i) => request(base, methods[i % methods.length], routes[i % routes.length], { body: login('mixed@example.test') }));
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

  section(`${mitigation}: ordinary use`);
  await settle();
  const reads = await burst(12, (i) => request(base, ['GET', 'HEAD', 'OPTIONS'][i % 3], '/api/v1/accounts'));
  s = await stats(base);
  check('reads are never limited', [], only(reads, [404]));
  check('and run side by side', true, s.maxReads > 1);
  const inTurn = [];
  for (let i = 0; i < 4; i++) inTurn.push(await request(base, 'POST', '/api/v1/transactions/expense', { body: '{}' }));
  check('writes one after the other all pass', [404, 404, 404, 404], inTurn);
  const writing = request(base, 'POST', '/api/v1/slow', { body: '{}' });
  await sleep(400);
  check('a read passes while a write is in progress', 404, await request(base, 'GET', '/api/v1/accounts'));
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

try {
  docker('network', 'create', NET);
  docker('run', '-d', '--name', `${RUN}-api`, '--network', NET, '--network-alias', 'api', NODE, 'node', '-e', STAND_IN);
  await sleep(1500);
  for (const mitigation of ['xff-0.3.0', 'sec-001-0.3.0']) await against(mitigation);
} finally {
  for (const name of docker('ps', '-a', '--filter', `name=${RUN}`, '--format', '{{.Names}}').split('\n').filter(Boolean)) quiet('rm', '-f', '-v', name);
  quiet('network', 'rm', NET);
  const left = [
    quiet('ps', '-a', '--filter', `name=${RUN}`, '--format', '{{.Names}}').stdout.trim(),
    quiet('network', 'ls', '--filter', `name=${RUN}`, '--format', '{{.Name}}').stdout.trim(),
  ].filter(Boolean);
  console.log(left.length ? `CLEANUP INCOMPLETE: ${left.join(', ')}` : 'cleanup verified: no container or network left');
}
done();
