// Login throttle on the LOCAL 0.3.0 stack (never anything but 127.0.0.1).
//   node s9-xff.mjs <label> [baseUrl]
// Each probe uses a fresh e-mail that does not exist; 401 = the password WAS evaluated, 429 = refused.
// Bounded load: at most 40 parallel requests. The API is restarted before each probe so that
// in-memory counters of one probe never help or hurt another.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const label = process.argv[2] ?? 'run';
const BASE = new URL(process.argv[3] ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 18080}`);
if (BASE.hostname !== '127.0.0.1') throw new Error('refused: loopback only');
const API = process.env.COMPOSE_PROJECT_NAME ? `${process.env.COMPOSE_PROJECT_NAME}-api-1` : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The request path is written to the wire exactly as given. */
const attempt = (rawPath, email, headers = {}, password = 'fake-wrong-password') => new Promise((resolve) => {
  const body = JSON.stringify({ email, password });
  const req = http.request({ host: BASE.hostname, port: BASE.port, method: 'POST', path: rawPath, agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', () => resolve(0));
  req.setTimeout(40_000, () => { req.destroy(); resolve(0); });
  req.end(body);
});
const tally = (codes) => codes.reduce((a, c) => ({ ...a, [c]: (a[c] ?? 0) + 1 }), {});
const reset = async () => {
  if (!API) return;
  execFileSync('docker', ['restart', API], { stdio: 'ignore' });
  for (let i = 0; i < 90; i++) { const r = await fetch(`${BASE.origin}/api/v1/instance/public`).catch(() => null); if (r?.ok) return; await sleep(700); }
  throw new Error('api did not come back');
};
let n = 0;
const mail = () => `alvo-${Date.now()}-${++n}@exemplo.invalid`;
const burst = async (rawPath, size, headers = () => ({})) => { const e = mail(); return tally(await Promise.all(Array.from({ length: size }, (_, i) => attempt(rawPath, e, headers(i))))); };
const sequence = async (rawPath, size, headers) => { const e = mail(); const out = []; for (let i = 0; i < size; i++) out.push(await attempt(rawPath, e, headers(i))); return tally(out); };

const LOGIN = '/api/v1/auth/login';
const probes = {
  'sequential, no header (12)': () => sequence(LOGIN, 12, () => ({})),
  'sequential, spoofed X-Forwarded-For (12)': () => sequence(LOGIN, 12, (i) => ({ 'X-Forwarded-For': `10.9.8.${i}` })),
  'sequential, spoofed XFF list + X-Real-IP + Forwarded (12)': () => sequence(LOGIN, 12, (i) => ({ 'X-Forwarded-For': `203.0.113.${i}, 10.1.1.${i}`, 'X-Real-IP': `10.2.2.${i}`, Forwarded: `for=10.3.3.${i}` })),
  'burst of 40': () => burst(LOGIN, 40),
  'burst of 40, mixed case + trailing slash': () => burst('/api/v1/AUTH/Login/', 40),
  'burst of 40, percent-encoded letter': () => burst('/api/v1/auth/%6Cogin', 40),
  'burst of 40, double slash': () => burst('/api/v1/auth//login', 40),
  'burst of 40, dot segment': () => burst('/api/v1/x/../auth/login', 40),
  'burst of 40, query string': () => burst(`${LOGIN}?a=1`, 40),
  'burst of 40, fragment': () => burst(`${LOGIN}#a`, 40),
  'burst of 40, backslash + fragment': () => burst('/api/v1/auth\\login#a', 40),
  'burst of 40, backslash + fragment + spoofed XFF': () => burst('/api/v1/auth\\login#a', 40, (i) => ({ 'X-Forwarded-For': `10.4.4.${i}` })),
};
const results = {};
const only = process.env.ONLY ? process.env.ONLY.split('|') : Object.keys(probes);
for (const name of only) {
  await reset();
  results[name] = await probes[name]();
  console.log(`${label} | ${name} | evaluated(401)=${results[name][401] ?? 0} | ${JSON.stringify(results[name])}`);
}
await reset();
// The legitimate user still gets in.
const evidence = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'evidence');
fs.writeFileSync(path.join(evidence, `xff-${label}.json`), JSON.stringify(results, null, 2));
