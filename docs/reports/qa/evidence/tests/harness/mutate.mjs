#!/usr/bin/env node
// Manual mutation testing in the DISPOSABLE copy (never in the repository).
//   node mutate.mjs --check            every edit matches exactly once
//   node mutate.mjs [ID ...]           run all (or the given) mutations
//   node mutate.mjs --repeat N ID ...  run each given mutation N times
// One suite at a time, 2 workers, no retries. The original file is restored and
// its SHA-256 verified after every mutation, also when the run is interrupted.
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// MUT_LIST selects another list (e.g. ./mutations-extra.mjs); default: the fixed one.
const { default: mutations } = await import(process.env.MUT_LIST ?? './mutations.mjs');

const A = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(A, 'src');
if (!SRC.includes('/scratchpad/agents/tests/src')) throw new Error('refusing to mutate outside the disposable copy');
const OUT = join(A, 'logs/mut');
mkdirSync(OUT, { recursive: true });
const HIT = "process.getBuiltinModule('node:fs').appendFileSync(process.env.MUT_HIT ?? '/dev/null', '.')";
// Extra probe for mutations whose change is inside SQL or a constant.
const EXTRA = {
  M26: { find: 'const sums = await client.$queryRaw', replace: `${HIT};\n    const sums = await client.$queryRaw` },
};
const OVERRIDE = {
  M16: "const ACTIVE_MEMBERSHIP = { get where() { __HIT__; return {}; }, take: 1, orderBy: { createdAt: 'asc' as const } };",
};
const sha = (s) => createHash('sha256').update(s).digest('hex');
const count = (hay, needle) => hay.split(needle).length - 1;

function mutated(mu) {
  const path = join(SRC, mu.file);
  const original = readFileSync(path, 'utf8');
  let text = original;
  const edits = mu.edits.map((e) => ({ ...e, replace: OVERRIDE[mu.id] ?? e.replace }));
  if (EXTRA[mu.id]) edits.push(EXTRA[mu.id]);
  for (const e of edits) {
    const n = count(text, e.find);
    if (n !== 1) throw new Error(`${mu.id}: expected exactly one match in ${mu.file}, found ${n}: ${e.find.slice(0, 80)}`);
    text = text.replace(e.find, () => e.replace.split('__HIT__').join(HIT));
  }
  if (!text.includes('MUT_HIT')) throw new Error(`${mu.id}: no execution probe`);
  return { path, original, text };
}

const psql = (sql) => execFileSync('docker', ['exec', 'home-erp-qa-tests-pg', 'psql', '-U', 'qa', '-d', 'qa', '-v', 'ON_ERROR_STOP=1', '-qtAc', sql], { encoding: 'utf8' });

function suite(tag, cwd, args, env, hitFile) {
  const json = join(OUT, `${tag}.json`);
  rmSync(json, { force: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...args, '--maxWorkers=2', '--minWorkers=1', '--reporter=default', '--reporter=json', `--outputFile.json=${json}`], {
    cwd, encoding: 'utf8', timeout: 8 * 60_000, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env, MUT_HIT: hitFile, TMPDIR: join(A, 'tmp') },
  });
  writeFileSync(join(OUT, `${tag}.log`), `${r.stdout}\n--- stderr ---\n${r.stderr}`);
  let report = null;
  try { report = JSON.parse(readFileSync(json, 'utf8')); } catch { /* no report */ }
  const failed = [];
  const fileErrors = [];
  for (const f of report?.testResults ?? []) {
    const bad = f.assertionResults.filter((t) => t.status === 'failed');
    for (const t of bad) failed.push({ file: f.name.split('/').pop(), name: t.fullName.trim(), message: (t.failureMessages[0] ?? '').split('\n')[0].slice(0, 220) });
    if (f.status === 'failed' && bad.length === 0) fileErrors.push(`${f.name.split('/').pop()}: ${String(f.message).slice(0, 200)}`);
  }
  return { exit: r.status, signal: r.signal, passed: report?.numPassedTests ?? null, total: report?.numTotalTests ?? null, failed, fileErrors };
}

function runOne(mu, label) {
  const { path, original, text } = mutated(mu);
  const before = sha(original);
  const hits = {};
  const result = { id: mu.id, area: mu.area, desc: mu.desc, file: mu.file, suites: {} };
  const restore = () => writeFileSync(path, original);
  const onSignal = () => { restore(); process.exit(130); };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    writeFileSync(path, text);
    const go = (name, cwd, args, env = {}) => {
      const hitFile = join(OUT, `${label}.${name}.hit`);
      rmSync(hitFile, { force: true });
      result.suites[name] = suite(`${label}.${name}`, cwd, args, env, hitFile);
      hits[name] = existsSync(hitFile) ? statSync(hitFile).size : 0;
    };
    if (mu.app === 'agent') {
      go('unit', join(SRC, 'apps/backup-agent'), []);
    } else {
      go('unit', join(SRC, 'apps/api'), []);
      const db = `m_${label.toLowerCase().replace(/[^a-z0-9]/g, '')}_it`;
      psql(`create database ${db} template tmpl_it`);
      const url = `postgresql://qa@127.0.0.1:5447/${db}?schema=public`;
      go('integration', join(SRC, 'apps/api'), ['-c', 'vitest.integration.config.ts'], { DATABASE_URL: url, TEST_DATABASE_URL: url });
      psql(`drop database ${db} with (force)`);
    }
  } finally {
    restore();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
  if (sha(readFileSync(path, 'utf8')) !== before) throw new Error(`${mu.id}: restore failed`);
  const all = Object.values(result.suites);
  const nFailed = all.reduce((n, s) => n + s.failed.length, 0);
  const broken = all.some((s) => s.exit !== 0 && s.failed.length === 0);
  result.hits = hits;
  result.verdict = nFailed > 0 ? 'MORTA' : broken ? 'INSPECIONAR' : Object.values(hits).some((h) => h > 0) ? 'SOBREVIVEU (executada)' : 'SOBREVIVEU (NÃO executada)';
  writeFileSync(join(OUT, `${label}.result.json`), JSON.stringify(result, null, 2));
  const part = (n) => (result.suites[n] ? `${result.suites[n].failed.length}f/${result.suites[n].total}` : '-');
  const line = [label, mu.area, result.verdict, `unit=${part('unit')}`, `it=${part('integration')}`, `hits=${JSON.stringify(hits)}`, 'restored=sha-ok'].join('\t');
  console.log(line);
  appendFileSync(join(A, 'evidence/mutations.tsv'), `${line}\n`);
  for (const [name, s] of Object.entries(result.suites)) {
    for (const f of s.failed.slice(0, 6)) console.log(`    [${name}] ${f.file} :: ${f.name} :: ${f.message}`);
    if (s.failed.length > 6) console.log(`    [${name}] ... +${s.failed.length - 6}`);
    for (const e of s.fileErrors) console.log(`    [${name}] FILE ERROR ${e}`);
  }
}

let args = process.argv.slice(2);
if (args[0] === '--check') {
  let bad = 0;
  for (const mu of mutations) {
    try { mutated(mu); } catch (e) { bad++; console.error(e.message); }
  }
  console.log(`${mutations.length} mutations, ${bad} not applicable`);
  process.exit(bad ? 1 : 0);
}
let repeat = 1;
if (args[0] === '--repeat') { repeat = Number(args[1]); args = args.slice(2); }
const chosen = args.length ? args.map((id) => mutations.find((x) => x.id === id) ?? (() => { throw new Error(`unknown ${id}`); })()) : mutations;
for (const mu of chosen) for (let i = 1; i <= repeat; i++) runOne(mu, repeat > 1 ? `${mu.id}r${i}` : mu.id);
console.log('done');
