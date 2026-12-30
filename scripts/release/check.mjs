#!/usr/bin/env node
// Verifica que a versão é coerente antes de qualquer publicação.
//   node scripts/release/check.mjs               # estado do repositório
//   node scripts/release/check.mjs --tag v0.3.0  # e que o tag corresponde (pipeline de release)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, readPackageVersions } from './packages.mjs';
import { changelogSection, channelOf, tagOf } from './lib.mjs';

const errors = [];
const versions = readPackageVersions();
const version = versions[0].version;
for (const p of versions) if (p.version !== version) errors.push(`${p.file} está em ${p.version}, esperado ${version}.`);

let channel = null;
try {
  channel = channelOf(version);
} catch (e) {
  errors.push(e.message);
}

const tagIdx = process.argv.indexOf('--tag');
if (tagIdx !== -1) {
  const tag = process.argv[tagIdx + 1];
  if (channel === 'development') errors.push('Versões -alpha (development) não têm tag: são publicadas pelo workflow manual.');
  else if (tag !== tagOf(version)) errors.push(`O tag ${tag} não corresponde à versão dos pacotes (${tagOf(version)}).`);
}

if (channel === 'stable' && tagIdx !== -1) {
  const log = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  if (!changelogSection(log, version)) errors.push(`CHANGELOG.md não tem a secção "## [${version}]".`);
}

// Regra do dono: cada versão estável diz como se atualiza, no PR que a publica.
if (channel === 'stable' && !changelogSection(readFileSync(join(ROOT, 'UPGRADE.md'), 'utf8'), version)) {
  errors.push(`UPGRADE.md não tem a secção "## [${version}]" com os passos de atualização.`);
}

if (errors.length) {
  console.error(errors.map((e) => `✖ ${e}`).join('\n'));
  process.exit(1);
}
console.log(`✔ versão ${version} (canal ${channel}) coerente em ${versions.length} pacotes`);
