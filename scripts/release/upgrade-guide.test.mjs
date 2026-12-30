import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';
import { changelogSection, compareSemver } from './lib.mjs';

const read = (file) => readFileSync(join(ROOT, file), 'utf8');

test('cada versão estável depois da 1.0.0 tem os seus passos no UPGRADE.md', () => {
  const guide = read('UPGRADE.md');
  const versions = [...read('CHANGELOG.md').matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1]);
  const covered = versions.filter((v) => compareSemver(v, '1.0.0') > 0);
  assert.ok(covered.includes('2.0.0'));
  assert.deepEqual(
    covered.filter((v) => !changelogSection(guide, v)),
    [],
  );
});
