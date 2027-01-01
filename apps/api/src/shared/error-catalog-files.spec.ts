import { describe, expect, it } from 'vitest';
import { readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadErrorsCatalog } from './error-catalog';

// The same folder the web bundles and the API reads at runtime (packages/i18n/locales).
const LOCALES = join(__dirname, '..', '..', '..', '..', 'packages', 'i18n', 'locales');

describe('errors catalog files (ADR-0064)', () => {
  it('every locale folder loads with no code defined twice', () => {
    for (const locale of readdirSync(LOCALES)) {
      const catalog = loadErrorsCatalog(join(LOCALES, locale));
      expect(Object.keys(catalog).length, locale).toBeGreaterThan(0);
    }
  });

  it('refuses a code defined in two files of one locale', () => {
    const dir = mkdtempSync(join(tmpdir(), 'errors-'));
    writeFileSync(join(dir, 'errors-a.json'), JSON.stringify({ SAME_CODE: 'um' }));
    writeFileSync(join(dir, 'errors-b.json'), JSON.stringify({ SAME_CODE: 'dois' }));
    expect(() => loadErrorsCatalog(dir)).toThrow(/duplicate messageCode.*SAME_CODE/);
  });
});
