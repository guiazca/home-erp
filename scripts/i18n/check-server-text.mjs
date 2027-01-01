// Ratchet for the text the API builds itself (ADR-0036, ponto 4; ADR-0064).
//
// The API sends codes for the web to translate; the text it still builds with
// textOrCode / errorText (the catalog, in the person's language) is counted per file in
// scripts/i18n/server-text-baseline.json. A file may not gain calls, and a new file may
// not start with any. When a file loses calls, the baseline must go down too, so the
// number only falls.
//
//   node scripts/i18n/check-server-text.mjs            sai com 1 se um ficheiro cresceu ou se a linha de base ficou por atualizar
//   node scripts/i18n/check-server-text.mjs --update   grava a contagem atual como nova linha de base

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(here, '..', '..');
const SRC = join(REPO_ROOT, 'apps', 'api', 'src');
const BASELINE = join(here, 'server-text-baseline.json');

// The definition of the helpers is not a use of them.
const DEFINITION = 'shared/error-catalog.ts';
const CALL = /\b(?:textOrCode|textOrCodeIn|errorText|errorTextIn)\(/g;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      yield* walk(full);
    } else if (/\.ts$/.test(name) && !/\.(spec|itest)\.ts$/.test(name)) {
      yield full;
    }
  }
}

/** Current count per file, keyed by the path under apps/api/src. Only files with calls. */
export function countCalls() {
  const counts = {};
  for (const full of walk(SRC)) {
    const path = relative(SRC, full).split(sep).join('/');
    if (path === DEFINITION) continue;
    const matches = readFileSync(full, 'utf8').match(CALL);
    if (matches) counts[path] = matches.length;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function main() {
  const current = countCalls();
  if (process.argv.includes('--update')) {
    writeFileSync(BASELINE, JSON.stringify(current, null, 2) + '\n');
    console.log(`server-text baseline: ${Object.values(current).reduce((a, b) => a + b, 0)} calls in ${Object.keys(current).length} files`);
    return 0;
  }
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const grew = [];
  const fell = [];
  for (const [path, n] of Object.entries(current)) {
    const was = baseline[path] ?? 0;
    if (n > was) grew.push(`${path}: ${was} -> ${n}`);
  }
  for (const [path, was] of Object.entries(baseline)) {
    const n = current[path] ?? 0;
    if (n < was) fell.push(`${path}: ${was} -> ${n}`);
  }
  if (grew.length) {
    console.error('Texto construído pela API a mais (ADR-0064): devolva um código e parâmetros, não texto.');
    for (const line of grew) console.error(`  ${line}`);
  }
  if (fell.length) {
    console.error('Contagem desceu: atualize a linha de base com --update e faça commit dela.');
    for (const line of fell) console.error(`  ${line}`);
  }
  if (grew.length || fell.length) return 1;
  console.log(
    `server-text ratchet OK: ${Object.values(current).reduce((a, b) => a + b, 0)} calls in ${Object.keys(current).length} files.`,
  );
  return 0;
}

process.exitCode = main();
