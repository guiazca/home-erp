#!/usr/bin/env node
// Runs the behavioural probes on the original code, or on one mutant.
//   node probe.mjs original          all probes must pass
//   node probe.mjs M08 [M09 ...]     the probe P-<id> must fail on each mutant
// The probe file is copied into the disposable copy and removed afterwards.
import { spawnSync, execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mutations from './mutations.mjs';

const A = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API = join(A, 'src/apps/api');
const target = join(API, 'test/integration/zz-qa-probes.itest.ts');
const psql = (sql) => execFileSync('docker', ['exec', 'home-erp-qa-tests-pg', 'psql', '-U', 'qa', '-d', 'qa', '-qtAc', sql], { encoding: 'utf8' });

function run(label, id) {
  const db = `probe_${label.toLowerCase()}_it`;
  psql(`drop database if exists ${db} with (force)`);
  psql(`create database ${db} template tmpl_it`);
  const url = `postgresql://qa@127.0.0.1:5447/${db}?schema=public`;
  const json = join(A, `logs/probe-${label}.json`);
  const args = ['exec', 'vitest', 'run', '-c', 'vitest.integration.config.ts', 'zz-qa-probes', '--maxWorkers=2', '--minWorkers=1', '--reporter=default', '--reporter=json', `--outputFile.json=${json}`];
  if (id) args.push('-t', `P-${id} `);
  const r = spawnSync('pnpm', args, { cwd: API, encoding: 'utf8', env: { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url, TMPDIR: join(A, 'tmp') } });
  writeFileSync(join(A, `logs/probe-${label}.log`), `${r.stdout}\n${r.stderr}`);
  const report = JSON.parse(readFileSync(json, 'utf8'));
  for (const f of report.testResults) {
    for (const t of f.assertionResults.filter((x) => x.status !== 'skipped' && x.status !== 'pending')) {
      console.log(`${label}\t${t.status}\t${t.title}\t${(t.failureMessages[0] ?? '').split('\n')[0].slice(0, 200)}`);
    }
    if (f.assertionResults.length === 0) console.log(`${label}\tFILE ERROR\t${String(f.message).slice(0, 300)}`);
  }
  for (const line of r.stdout.split('\n').filter((l) => l.startsWith('P-M24 detail'))) console.log(`${label}\t${line.slice(0, 600)}`);
  psql(`drop database ${db} with (force)`);
}

copyFileSync(join(A, 'harness/probes.itest.ts'), target);
try {
  for (const id of process.argv.slice(2)) {
    if (id === 'original') { run('original'); continue; }
    const mu = mutations.find((m) => m.id === id);
    const path = join(A, 'src', mu.file);
    const original = readFileSync(path, 'utf8');
    let text = original;
    for (const e of mu.edits) text = text.replace(e.find, () => e.replace.split('__HIT__').join('void 0'));
    if (text === original) throw new Error('mutation did not apply');
    try {
      writeFileSync(path, text);
      run(id, id);
    } finally {
      writeFileSync(path, original);
    }
    if (readFileSync(path, 'utf8') !== original) throw new Error('restore failed');
  }
} finally {
  rmSync(target, { force: true });
}
