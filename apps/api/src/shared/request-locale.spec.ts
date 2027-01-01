import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { activeLocale, errorText, installationLocale, setActiveLocale, setRequestLocale, withRequestScope } from './error-catalog';

// A code that exists in every catalog, so the text differs per language.
const CODE = 'INSTANCE_ADMIN_ONLY_LANGUAGE';

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('language per request (ADR-0064)', () => {
  afterEach(() => setActiveLocale('pt-PT'));

  it('uses the installation language outside a request', () => {
    setActiveLocale('pt-PT');
    expect(activeLocale()).toBe('pt-PT');
    expect(installationLocale()).toBe('pt-PT');
  });

  it('uses the language the person chose inside their request', () => {
    setActiveLocale('pt-PT');
    withRequestScope(() => {
      setRequestLocale('en');
      expect(activeLocale()).toBe('en');
      expect(errorText(CODE)).toBe(errorTextOf('en'));
    });
  });

  it('keeps the installation language for a person who chose none', () => {
    setActiveLocale('es');
    withRequestScope(() => {
      expect(activeLocale()).toBe('es');
    });
  });

  it('does not let concurrent requests share their language', async () => {
    setActiveLocale('pt-PT');
    const seen: Record<string, string[]> = { a: [], b: [] };

    const request = (name: 'a' | 'b', locale: string) =>
      new Promise<void>((resolve) => {
        void withRequestScope(async () => {
          setRequestLocale(locale);
          seen[name]!.push(activeLocale());
          await tick();
          seen[name]!.push(activeLocale());
          await tick();
          seen[name]!.push(errorText(CODE) ?? '');
          resolve();
        });
      });

    await Promise.all([request('a', 'en'), request('b', 'pl')]);

    expect(seen.a).toEqual(['en', 'en', errorTextOf('en')]);
    expect(seen.b).toEqual(['pl', 'pl', errorTextOf('pl')]);
  });

  it('ignores a language without a catalog', () => {
    withRequestScope(() => {
      setRequestLocale('de');
      expect(activeLocale()).toBe('pt-PT');
    });
  });
});

function errorTextOf(locale: string): string {
  // The text the catalog of that language holds for the code, read from the same files the API reads.
  const dir = join(__dirname, '..', '..', '..', '..', 'packages', 'i18n', 'locales', locale);
  for (const name of readdirSync(dir)) {
    if (!/^errors.*\.json$/.test(name)) continue;
    const catalog = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, string>;
    if (CODE in catalog) return catalog[CODE] ?? '';
  }
  throw new Error(`no ${CODE} in ${locale}`);
}
