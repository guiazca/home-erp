#!/usr/bin/env node
// Which synthetic (fake, generated here) secrets does the audited secret-scan
// catch? Each case runs in its own throwaway git repository in the audit folder.
//   node secret-scan-cases.mjs <path to secret-scan.sh> <scratch dir>
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [script, scratch] = process.argv.slice(2);
// Assembled at run time so that no literal credential exists in this file.
const fake = (n) => 'Zq7'.repeat(20).slice(0, n);
const cases = [
  ['control: TS quoted assignment', 'a.ts', `const password = "${fake(24)}";\n`],
  ['control: PEM private key block', 'a.txt', `-----BEGIN ${'RSA PRIVATE'} KEY-----\n`],
  ['JSON quoted key', 'config.json', `{ "password": "${fake(24)}" }\n`],
  ['unquoted env assignment in a non-.env file', 'deploy/prod.env.sample', `SESSION_SECRET=${fake(40)}\n`],
  ['unquoted YAML (compose)', 'deploy/compose.yaml', `      POSTGRES_PASSWORD: ${fake(24)}\n`],
  ['file named prod.env (not .env*)', 'deploy/prod.env', `POSTGRES_PASSWORD=${fake(24)}\n`],
  ['nested .env', 'apps/api/.env', `X=${fake(24)}\n`],
  ['GitHub fine-grained token', 'a.md', `github_pat_${'A1b2'.repeat(21)}\n`],
  ['Docker Hub token', 'a.md', `dckr_pat_${'A1b2'.repeat(7)}\n`],
  ['line containing the word "sample" hides it', 'a.ts', `const secret = "${fake(24)}"; // sample\n`],
];

for (const [label, file, body] of cases) {
  const dir = mkdtempSync(join(scratch, 'scan-'));
  try {
    const git = (...a) => execFileSync('git', a, { cwd: dir });
    git('init', '-q');
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), body);
    git('add', '-f', '-A');
    const r = spawnSync('bash', [script], { cwd: dir, encoding: 'utf8' });
    console.log(`${r.status === 0 ? 'NOT DETECTED' : 'detected    '}\texit=${r.status}\t${label}\t(${file})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
