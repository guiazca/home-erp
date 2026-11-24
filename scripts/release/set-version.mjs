#!/usr/bin/env node
// node scripts/release/set-version.mjs 0.3.0
import { writePackageVersion } from './packages.mjs';
import { channelOf } from './lib.mjs';

const version = process.argv[2];
if (!version) {
  console.error('Uso: set-version.mjs <X.Y.Z | X.Y.Z-beta.N | X.Y.Z-alpha.N>');
  process.exit(2);
}
try {
  const channel = channelOf(version);
  writePackageVersion(version);
  console.log(`Versão ${version} (canal ${channel}) escrita nos package.json.`);
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exit(1);
}
