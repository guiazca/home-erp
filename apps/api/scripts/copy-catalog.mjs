// Merges the errors catalog (packages/i18n/locales/pt-PT/errors*.json) into
// dist/catalog/errors.json, so the production image carries the texts without
// packages/i18n. Runs after `nest build`. A code defined twice fails the build.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(here, '..', '..', '..', 'packages', 'i18n', 'locales', 'pt-PT');
const target = join(here, '..', 'dist', 'catalog', 'errors.json');

const merged = {};
for (const name of readdirSync(sourceDir).sort()) {
  if (!/^errors.*\.json$/.test(name)) continue;
  const part = JSON.parse(readFileSync(join(sourceDir, name), 'utf8'));
  for (const [code, text] of Object.entries(part)) {
    if (code in merged) throw new Error(`messageCode duplicado no catálogo: ${code} (${name})`);
    merged[code] = text;
  }
}

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(merged, null, 2) + '\n');
console.log(`catalog: ${Object.keys(merged).length} códigos -> ${target}`);
