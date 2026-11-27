#!/usr/bin/env node
// Does the MANUAL isolation sweep (not part of CI, not part of `pnpm smoke`)
// catch a mutation that the automated suites missed? Builds the API in the
// disposable copy, starts it on 127.0.0.1:3447 with a fresh database, runs
// scripts/smoke-test-isolation.mjs and stops the process it started. Waiting is
// event driven (the API's own "Health em" log line), no sleeps and no polling.
//   node smoke-mutant.mjs original | <ID> ...
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, createWriteStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mutations from './mutations.mjs';

const A = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(A, 'src');
const API = join(SRC, 'apps/api');
const PORT = '3447';
const psql = (sql) => execFileSync('docker', ['exec', 'home-erp-qa-tests-pg', 'psql', '-U', 'qa', '-d', 'qa', '-qtAc', sql], { encoding: 'utf8' });
mkdirSync(join(A, 'files'), { recursive: true });

async function smoke(label) {
  const build = spawnSync('pnpm', ['exec', 'nest', 'build'], { cwd: API, encoding: 'utf8' });
  if (build.status !== 0) throw new Error(`build failed: ${build.stdout}${build.stderr}`);
  const db = `smoke_${label.toLowerCase()}`;
  psql(`create database ${db} template tmpl_it`);
  const env = {
    ...process.env,
    DATABASE_URL: `postgresql://qa@127.0.0.1:5447/${db}?schema=public&connection_limit=10`,
    API_HOST: '127.0.0.1', API_PORT: PORT, NODE_ENV: 'development',
    SESSION_SECRET: 'qa-synthetic-session-secret-0123456789abcdef',
    STORAGE_DIR: join(A, 'files'), TMPDIR: join(A, 'tmp'),
  };
  const log = createWriteStream(join(A, `logs/api-${label}.log`));
  const api = spawn('node', ['dist/main.js'], { cwd: API, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((r) => api.on('exit', r));
  try {
    await new Promise((ok, fail) => {
      const limit = AbortSignal.timeout(60_000);
      limit.addEventListener('abort', () => fail(new Error('API not ready in 60 s')));
      api.stdout.on('data', (b) => { log.write(b); if (String(b).includes('Health em')) ok(); });
      api.stderr.on('data', (b) => log.write(b));
      api.on('exit', (c) => fail(new Error(`API exited early (${c})`)));
    });
    const r = spawnSync('node', ['scripts/smoke-test-isolation.mjs', `http://127.0.0.1:${PORT}`], { cwd: SRC, encoding: 'utf8', timeout: 240_000, maxBuffer: 32 * 1024 * 1024 });
    const out = `${r.stdout}\n${r.stderr}`.replace(/\x1b\[[0-9;]*m/g, '');
    writeFileSync(join(A, `logs/smoke-${label}.log`), out);
    const fails = out.split('\n').filter((l) => /^\s*FAIL /.test(l)).map((l) => l.trim().slice(0, 180));
    const tail = out.trim().split('\n').slice(-3).join(' | ').slice(0, 300);
    console.log(`${label}\tapi_pid=${api.pid}\tsmoke_exit=${r.status}\tfailed_checks=${fails.length}\t${tail}`);
    for (const f of fails.slice(0, 5)) console.log(`    ${f}`);
  } finally {
    api.kill('SIGTERM');
    await exited;
    log.end();
    psql(`drop database ${db} with (force)`);
  }
}

for (const id of process.argv.slice(2)) {
  if (id === 'original') { await smoke('original'); continue; }
  const mu = mutations.find((m) => m.id === id);
  const path = join(SRC, mu.file);
  const original = readFileSync(path, 'utf8');
  let text = original;
  for (const e of mu.edits) text = text.replace(e.find, () => e.replace.split('__HIT__').join('void 0'));
  if (text === original) throw new Error('mutation did not apply');
  try {
    writeFileSync(path, text);
    await smoke(id);
  } finally {
    writeFileSync(path, original);
  }
  if (readFileSync(path, 'utf8') !== original) throw new Error('restore failed');
}
