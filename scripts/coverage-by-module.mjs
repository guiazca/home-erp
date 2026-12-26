#!/usr/bin/env node
// Resume um coverage-summary.json (reporter json-summary do Vitest) por módulo.
// Uso: node scripts/coverage-by-module.mjs <coverage-summary.json> [profundidade]
//   profundidade: nº de pastas sob src/ que formam o módulo (omissão 1).
//   Ex.: api → src/bills/... = módulo «bills»; web com profundidade 2 → «pages/bills».
// Sem dependências. Imprime uma tabela em Markdown ordenada pela cobertura de linhas.
import { readFileSync } from 'node:fs';

const [, , file, depthArg = '1'] = process.argv;
if (!file) {
  console.error('Uso: node scripts/coverage-by-module.mjs <coverage-summary.json> [profundidade]');
  process.exit(1);
}
const depth = depthArg === undefined ? Infinity : Number(depthArg);
if (!(depth === Infinity || (Number.isInteger(depth) && depth > 0))) {
  console.error('A profundidade tem de ser um inteiro positivo.');
  process.exit(1);
}
const summary = JSON.parse(readFileSync(file, 'utf8'));
const METRICS = ['lines', 'statements', 'functions', 'branches'];

const groups = new Map();
for (const [path, data] of Object.entries(summary)) {
  if (path === 'total') continue;
  const normalized = path.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/src/');
  if (idx === -1) continue;
  const parts = normalized.slice(idx + '/src/'.length).split('/');
  const folders = parts.slice(0, -1).slice(0, depth);
  const key = folders.length > 0 ? folders.join('/') : '(raiz de src)';

  if (!groups.has(key)) {
    groups.set(key, { files: 0, untested: 0, m: Object.fromEntries(METRICS.map((k) => [k, { covered: 0, total: 0 }])) });
  }
  const g = groups.get(key);
  g.files += 1;
  if (data.lines.covered === 0) g.untested += 1;
  for (const k of METRICS) {
    g.m[k].covered += data[k].covered;
    g.m[k].total += data[k].total;
  }
}

const pct = (m) => (m.total === 0 ? 'n/a' : `${((m.covered / m.total) * 100).toFixed(2)}%`);
const lineValue = (g) => (g.m.lines.total === 0 ? 100 : (g.m.lines.covered / g.m.lines.total) * 100);

const rows = [...groups.entries()].sort((a, b) => lineValue(a[1]) - lineValue(b[1]));

console.log('| Módulo | Ficheiros | Sem linhas cobertas | Linhas | Sentenças | Funções | Branches |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [key, g] of rows) {
  console.log(
    `| ${key} | ${g.files} | ${g.untested} | ${pct(g.m.lines)} (${g.m.lines.covered}/${g.m.lines.total}) | ${pct(g.m.statements)} | ${pct(g.m.functions)} | ${pct(g.m.branches)} |`,
  );
}
const t = summary.total;
console.log(
  `| **Total** | ${rows.reduce((n, [, g]) => n + g.files, 0)} | ${rows.reduce((n, [, g]) => n + g.untested, 0)} | ${t.lines.pct}% (${t.lines.covered}/${t.lines.total}) | ${t.statements.pct}% | ${t.functions.pct}% | ${t.branches.pct}% |`,
);
