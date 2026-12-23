import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { errorText } from '../../shared/error-catalog';

/**
 * CI guard (ADR-0036, opção B): a DTO that names its message by catalog key must
 * point to a key that exists, or the client would get the key itself as text.
 */
const srcRoot = join(__dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('validation messages named by catalog key exist in the catalog', () => {
  it('every VALIDATION_* message key in a DTO has a catalog text', () => {
    const used = new Set<string>();
    for (const file of files(srcRoot)) {
      for (const match of readFileSync(file, 'utf8').matchAll(/message: '(VALIDATION_[A-Z0-9_]+)'/g)) used.add(match[1]!);
    }
    expect(used.size).toBeGreaterThan(0);
    expect([...used].filter((code) => errorText(code) === undefined)).toEqual([]);
  });
});
