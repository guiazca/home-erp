import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Todos os pacotes partilham a mesma versão: uma release é do produto, não de um pacote.
export const PACKAGE_FILES = ['package.json', 'apps/api/package.json', 'apps/web/package.json', 'apps/backup-agent/package.json'];

export const readPackageVersions = (root = ROOT) =>
  PACKAGE_FILES.map((f) => ({ file: f, version: JSON.parse(readFileSync(join(root, f), 'utf8')).version }));

export function writePackageVersion(version, root = ROOT) {
  for (const f of PACKAGE_FILES) {
    const path = join(root, f);
    const text = readFileSync(path, 'utf8');
    const next = text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`);
    if (next === text && !text.includes(`"version": "${version}"`)) throw new Error(`Não consegui atualizar ${f}`);
    writeFileSync(path, next);
  }
}
