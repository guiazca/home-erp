// Starts the built API on a fresh database, waits for its own "started" log line (an
// event, no polling), runs one command, and always stops the API.
// usage: node with-api.mjs <repo> <pg port> <db> <api port> <work dir> <cmd> [args...]
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
const [repo, pgPort, db, apiPort, work, cmd, ...args] = process.argv.slice(2);
mkdirSync(`${work}/files`, { recursive: true });
const url = `postgresql://qa@127.0.0.1:${pgPort}/${db}?schema=public&connection_limit=10`;
const env = { ...process.env, DATABASE_URL: url, API_PORT: apiPort, NODE_ENV: process.env.QA_NODE_ENV ?? 'production', COOKIE_SECURE: 'false', SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef', STORAGE_DIR: `${work}/files` };
execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: `${repo}/apps/api`, env, stdio: 'pipe' });
const api = spawn('node', ['dist/main.js'], { cwd: `${repo}/apps/api`, env, stdio: ['ignore', 'pipe', 'pipe'] });
const log = createWriteStream(`${work}/api-${db}.log`);
let child = null; let out = '';
const stop = (code) => { child?.kill(); api.kill(); setImmediate(() => process.exit(code)); };
const hard = setTimeout(() => { console.error('HARD TIMEOUT'); stop(3); }, Number(process.env.QA_TIMEOUT_MS ?? 240000));
api.on('exit', (c) => { if (!child) { console.error(`API exited before starting: ${c}`); stop(2); } });
const onData = (chunk) => {
  log.write(chunk);
  if (child) return;
  out += chunk;
  if (!/Nest application successfully started/.test(out)) return;
  child = spawn(cmd, args, { cwd: repo, stdio: 'inherit' });
  child.on('exit', (c) => { clearTimeout(hard); child = null; api.removeAllListeners('exit'); api.kill(); api.once('close', () => process.exit(c ?? 1)); });
};
api.stdout.on('data', onData); api.stderr.on('data', onData);
