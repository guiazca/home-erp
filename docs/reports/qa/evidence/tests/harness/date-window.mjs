#!/usr/bin/env node
// On which calendar days does the date-dependent recurring test fail?
// Two independent ways of setting "today", each on a fresh database:
//   shim : the clock-shift.cjs preload (moves the whole worker process)
//   fake : Vitest's own fake Date, injected into a temporary copy of the test file
//   node date-window.mjs <YYYY-MM-DD> ...
// exit 1 when the test fails on any of the given days.
import { spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const A = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API = join(A, 'src/apps/api');
const source = readFileSync(join(API, 'test/integration/recurring-audit.itest.ts'), 'utf8');
const copy = join(API, 'test/integration/zz-qa-date.itest.ts');
const psql = (sql) => execFileSync('docker', ['exec', 'home-erp-qa-tests-pg', 'psql', '-U', 'qa', '-d', 'qa', '-qtAc', sql], { encoding: 'utf8' });
const NAME = 'changing the day does not create a second charge';
let failures = 0;
let n = 0;

for (const date of process.argv.slice(2)) {
  for (const method of ['shim', 'fake']) {
    const db = `date_${++n}_${process.pid}_it`;
    psql(`create database ${db} template tmpl_it`);
    const url = `postgresql://qa@127.0.0.1:5447/${db}?schema=public`;
    const env = { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url, TMPDIR: join(A, 'tmp') };
    let file = 'recurring-audit';
    if (method === 'shim') {
      env.QA_CLOCK_OFFSET_MS = String(Date.parse(`${date}T12:00:00Z`) - Date.now());
      env.NODE_OPTIONS = `--require ${join(A, 'harness/clock-shift.cjs')}`;
    } else {
      const fake = `import { vi } from 'vitest';\nvi.useFakeTimers({ toFake: ['Date'] });\nvi.setSystemTime(new Date('${date}T12:00:00Z'));\n`;
      writeFileSync(copy, fake + source);
      file = 'zz-qa-date';
    }
    const json = join(A, `logs/date-${date}-${method}.json`);
    try {
      spawnSync('pnpm', ['exec', 'vitest', 'run', '-c', 'vitest.integration.config.ts', file, '-t', NAME, '--maxWorkers=2', '--minWorkers=1', '--reporter=json', `--outputFile.json=${json}`], { cwd: API, env, encoding: 'utf8' });
    } finally {
      rmSync(copy, { force: true });
      psql(`drop database ${db} with (force)`);
    }
    const t = JSON.parse(readFileSync(json, 'utf8')).testResults.flatMap((f) => f.assertionResults).find((x) => x.fullName.includes(NAME));
    if (t?.status !== 'passed') failures++;
    console.log(`${date}\t${method}\t${t?.status ?? 'NOT RUN'}\t${(t?.failureMessages?.[0] ?? '').split('\n')[0].slice(0, 120)}`);
  }
}
process.exit(failures ? 1 : 0);
