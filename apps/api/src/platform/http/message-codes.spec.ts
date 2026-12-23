import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CI guard (ADR-0036, ponto 2): every `messageCode` the API throws must exist in the
 * `errors` catalog. A code without a catalog text would fall back to the server text,
 * silently, so this fails the build instead.
 */
const here = __dirname;
const srcRoot = join(here, '..', '..');
const catalogDir = join(here, '../../../../../packages/i18n/locales/pt-PT');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

function catalogKeys(): Set<string> {
  const keys = new Set<string>();
  for (const name of readdirSync(catalogDir)) {
    if (!/^errors.*\.json$/.test(name)) continue;
    const catalog = JSON.parse(readFileSync(join(catalogDir, name), 'utf8')) as Record<string, unknown>;
    for (const key of Object.keys(catalog)) keys.add(key);
  }
  return keys;
}

describe('messageCode values exist in the errors catalog', () => {
  it('finds every code the API throws or builds', () => {
    const used = new Map<string, string>();
    for (const file of files(srcRoot)) {
      for (const match of readFileSync(file, 'utf8').matchAll(/messageCode: '([A-Z0-9_]+)'/g)) {
        used.set(match[1]!, file);
      }
    }
    expect(used.size).toBeGreaterThan(0);
    const known = catalogKeys();
    const missing = [...used].filter(([code]) => !known.has(code)).map(([code, file]) => `${code} (${file})`);
    expect(missing).toEqual([]);
  });
});
