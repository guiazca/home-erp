// Runs one script against a fresh empty database and a fresh API process (event-driven start, no polling).
// usage: node run-fresh.mjs <script.mjs> [more scripts run in sequence on their own fresh state]
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
const SP = '$SP';
const API = '<repo>/apps/api';
const URL_ = 'postgresql://qa@127.0.0.1:5471/xci?schema=public&connection_limit=10';
const psql = (q) => execFileSync('docker', ['exec', 'home-erp-qa-xci-pg', 'psql', '-U', 'qa', '-d', 'qa', '-v', 'ON_ERROR_STOP=1', '-c', q], { timeout: 30_000 });
let worst = 0;
for (const script of process.argv.slice(2)) {
  psql('drop database if exists xci with (force)');
  psql('create database xci');
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: API, env: { ...process.env, DATABASE_URL: URL_ }, stdio: 'ignore', timeout: 90_000 });
  const log = createWriteStream(`${SP}/agents/xci/api.log`, { flags: 'a' });
  const api = spawn('node', ['dist/main.js'], {
    cwd: API,
    env: { ...process.env, DATABASE_URL: URL_, API_PORT: '3391', NODE_ENV: 'development', SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef', STORAGE_DIR: `${SP}/agents/xci/files` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise((r) => api.once('exit', r));
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('API start timeout')), 45_000);
      let seen = '';
      api.stdout.on('data', (d) => { log.write(d); if (seen !== null) { seen += d; if (seen.includes('Health em')) { seen = null; clearTimeout(t); resolve(); } } });
      api.stderr.on('data', (d) => log.write(d));
      api.once('exit', (code) => reject(new Error(`API exited ${code}`)));
    });
    console.log(`\n=== ${script} (fresh database, API pid ${api.pid})`);
    const code = await new Promise((resolve) => {
      const p = spawn('node', [script, 'http://127.0.0.1:3391/api/v1'], { stdio: 'inherit', timeout: 150_000 });
      p.once('exit', (c) => resolve(c ?? 99));
    });
    console.log(`=== exit code ${code}`);
    worst = Math.max(worst, code);
  } finally {
    api.kill('SIGTERM');
    await exited;
    log.end();
  }
}
process.exit(worst);
