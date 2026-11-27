// usage: node crash-run.mjs <apiDir (contains dist/main.js)> <port> <dbUrl> [--random N] [--seed S] [--concurrency C] [--env NODE_ENV]
// Starts the API as a child, runs every variant, and treats ANY exit of the child as a finding.
// With --stop-on-death=false the child is restarted and the run continues (used on the unfixed code).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { deterministicCases, protocolCases, randomCase, prng, send, sleep, HOST } from './crash-lib.mjs';

const [apiDir, portS, dbUrl, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
const port = Number(portS);
const SEED = Number(opt('seed', 20261126));
const N = Number(opt('random', 1500));
const C = Math.min(20, Number(opt('concurrency', 20)));
const NODE_ENV = opt('env', 'production');
const restart = opt('restart', 'true') === 'true';
const only = opt('only', '');
const tag = opt('tag', 'run');
const outDir = new URL('../evidence/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

let child; let deaths = []; let stderrTail = '';
let dead = false;
async function start() {
  stderrTail = '';
  dead = false;
  child = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: dbUrl, API_PORT: String(port), NODE_ENV, SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef', STORAGE_DIR: outDir + 'files', TRUST_PROXY: 'loopback,uniquelocal' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const keep = (d) => {
    const s = d.toString();
    if (/Unhandled|Uncaught|node:events|Error \[|throw er|incorrect header|Z_DATA|ERR_BROTLI|ZSTD/.test(s) && !/"msg":"request/.test(s)) stderrTail = (stderrTail + s).slice(-3000);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', (d) => { stderrTail = (stderrTail + d.toString()).slice(-3000); });
  child.on('exit', () => { dead = true; });
  for (let i = 0; i < 200; i++) {
    if (await alive()) return;
    await sleep(100);
  }
  throw new Error('API did not start: ' + stderrTail);
}
async function alive() {
  try { const r = await fetch(`http://${HOST}:${port}/health/live`, { signal: AbortSignal.timeout(8000) }); return r.status === 200; } catch { return false; }
}
async function check(name, status) {
  await sleep(30);
  const ok = !dead && (await alive());
  if (!ok) {
    await sleep(500);
    if (dead || !(await alive())) {
      deaths.push({ name, status, exited: dead, exitCode: child.exitCode, signal: child.signalCode, error: (stderrTail.match(/Error[^\n]{0,200}/) ?? [''])[0] });
      if (!restart) throw new Error('died at ' + name);
      child.kill('SIGKILL'); await sleep(300); await start();
    }
  }
}

await start();
const statuses = {};
let ran = 0;
const results = [];
try {
  const det = [...deterministicCases(), ...protocolCases()].filter((c) => !only || c.name.includes(only));
  for (const c of det) {
    const st = await send(port, c);
    ran++; results.push(`${c.name}\t${st}`);
    await check(c.name, st);
  }
  console.log(`deterministic: ${det.length} run, deaths=${deaths.length}`);
  const detDeaths = deaths.length;
  // random phase, concurrent batches
  const rnd = prng(SEED);
  let i = 0;
  while (i < N) {
    const batch = [];
    for (let k = 0; k < C && i < N; k++, i++) batch.push(randomCase(rnd, i));
    const sts = await Promise.all(batch.map((c) => send(port, c)));
    for (const s of sts) statuses[s || 'none'] = (statuses[s || 'none'] ?? 0) + 1;
    ran += batch.length;
    await check(`batch@${i}: ${batch.map((c) => c.name).join(' | ')}`, '');
  }
  console.log(`random: ${N} run (seed ${SEED}, concurrency ${C}), deaths=${deaths.length - detDeaths}`);
  // concurrent replay of deterministic cases (not the bombs)
  const replay = det.filter((c) => !c.name.startsWith('bomb') && !c.name.startsWith('dribble'));
  const before = deaths.length;
  for (let k = 0; k < replay.length && N > 0; k += C) {
    await Promise.all(replay.slice(k, k + C).map((c) => send(port, c)));
    ran += Math.min(C, replay.length - k);
    await check(`replay@${k}: ${replay.slice(k, k + C).map((c) => c.name).join(' | ')}`, '');
  }
  console.log(`concurrent replay: deaths=${deaths.length - before}`);
  await sleep(7000); // late errors from lingering sockets
  await check('final-wait', '');
} catch (e) {
  console.log(String(e.message).slice(0, 300));
}
const byPrefix = {};
for (const d of deaths) { const k = d.name.split('/')[0] + '/' + (d.name.split('/')[2] ?? d.name.split('/')[1] ?? ''); byPrefix[k] = (byPrefix[k] ?? 0) + 1; }
writeFileSync(`${outDir}crash-${tag}.json`, JSON.stringify({ apiDir, NODE_ENV, seed: SEED, random: N, concurrency: C, ran, deaths, randomStatuses: statuses }, null, 1));
writeFileSync(`${outDir}crash-${tag}-statuses.tsv`, results.join('\n'));
console.log(`TOTAL requests=${ran} deaths=${deaths.length}`);
console.log(JSON.stringify(byPrefix));
console.log(deaths.slice(0, 12).map((d) => `${d.name.slice(0, 120)} => exit=${d.exitCode} ${d.error}`).join('\n'));
child.kill('SIGKILL');
process.exit(deaths.length ? 1 : 0);
