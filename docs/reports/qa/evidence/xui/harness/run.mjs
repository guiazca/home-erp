// Runner: fresh database from the migrated template, own API on 3381, run one script, stop the API.
// usage: node run.mjs <script.mjs> <dbname>   (database is kept for inspection with psql)
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [script, db] = process.argv.slice(2);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const psql = (sql) => execFileSync('docker', ['exec', 'home-erp-qa-xui-pg', 'psql', '-U', 'qa', '-d', 'qa', '-qc', sql], { stdio: ['ignore', 'pipe', 'pipe'] });
psql(`drop database if exists ${db}`);
psql(`create database ${db} template tmpl`);
const log = createWriteStream(join(root, `api-${db}.log`));
const api = spawn('node', ['dist/main.js'], {
  cwd: '<repo>/apps/api',
  env: {
    PATH: process.env.PATH, HOME: process.env.HOME,
    DATABASE_URL: `postgresql://qa@127.0.0.1:5461/${db}?schema=public&connection_limit=5`,
    API_PORT: '3381', NODE_ENV: 'development', SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef',
    STORAGE_DIR: join(root, 'files'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stopped = false;
const stop = () => { if (!stopped) { stopped = true; api.kill(); } };
process.on('exit', stop);
const guard = setTimeout(() => { console.error('runner timeout'); stop(); process.exit(2); }, 240_000);
await new Promise((ok, ko) => {
  let buffer = '';
  api.stdout.on('data', (d) => { log.write(d); buffer += d; if (buffer.includes('API em http')) ok(); });
  api.stderr.on('data', (d) => log.write(d));
  api.once('exit', (c) => ko(new Error(`API exited ${c}`)));
});
const child = spawn('node', [resolve(script), 'http://127.0.0.1:3381'], { stdio: 'inherit' });
child.on('exit', (code) => { clearTimeout(guard); stop(); console.log(`[runner] exit=${code}`); process.exitCode = code ?? 2; });
