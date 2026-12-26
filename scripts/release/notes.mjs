#!/usr/bin/env node
// Notas da release a partir do CHANGELOG: node scripts/release/notes.mjs <versão>
// Estável → secção "## [versão]". Beta/alpha → secção "## [Não lançado]".
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';
import { changelogSection, channelOf } from './lib.mjs';

const version = process.argv[2];
let stable;
try {
  stable = channelOf(version) === 'stable';
} catch (err) {
  console.error(`✖ ${err.message}`);
  process.exit(1);
}
const log = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
const section = changelogSection(log, stable ? version : 'Não lançado');
if (!section) {
  console.error(`✖ Sem secção no CHANGELOG para ${version}.`);
  process.exit(1);
}
console.log(section);
