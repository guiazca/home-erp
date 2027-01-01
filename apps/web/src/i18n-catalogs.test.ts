import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, resources } from '@home-erp/i18n';
import { catalogs } from '@home-erp/i18n/catalogs';

// Each language must mirror pt-PT: the same namespaces, the same keys and the
// same {{placeholders}}. Plural suffixes (_one, _few, _many, _other...) may
// differ because each language has its own CLDR plural categories, and the
// languageName entries name the language itself, so they are compared by shape only.

const PLURAL = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;
const TARGET_LOCALES = ['pt-BR', 'en', 'es', 'pl'] as const;

function leaves(node: unknown, prefix = '', out = new Map<string, string>()): Map<string, string> {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [key, value] of Object.entries(node)) {
      leaves(value, prefix ? `${prefix}.${key}` : key, out);
    }
  } else if (typeof node === 'string') {
    out.set(prefix, node);
  }
  return out;
}

const isLanguageName = (key: string) => key.startsWith('languageName');
const baseKey = (key: string) => key.replace(PLURAL, '');

function baseKeys(map: Map<string, string>): string[] {
  return [...new Set([...map.keys()].filter((key) => !isLanguageName(key)).map(baseKey))].sort();
}

function placeholdersByBaseKey(map: Map<string, string>): Map<string, string[]> {
  const byBase = new Map<string, Set<string>>();
  for (const [key, value] of map) {
    if (isLanguageName(key)) continue;
    const names = [...value.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '');
    const set = byBase.get(baseKey(key)) ?? new Set<string>();
    names.forEach((name) => set.add(name));
    byBase.set(baseKey(key), set);
  }
  return new Map([...byBase].map(([key, set]) => [key, [...set].sort()]));
}

const source = catalogs[DEFAULT_LOCALE] as unknown as Record<string, unknown>;

describe('i18n catalogues', () => {
  it('bundles every language the app offers, with pt-PT as the default', () => {
    expect(DEFAULT_LOCALE).toBe('pt-PT');
    expect(Object.keys(resources).sort()).toEqual(['en', 'es', 'pl', 'pt-BR', 'pt-PT']);
  });

  for (const locale of TARGET_LOCALES) {
    describe(locale, () => {
      const target = catalogs[locale] as unknown as Record<string, unknown>;

      it('has the same namespaces as pt-PT', () => {
        expect(Object.keys(target).sort()).toEqual(Object.keys(source).sort());
      });

      for (const namespace of Object.keys(source)) {
        it(`${namespace} has the same keys and placeholders as pt-PT`, () => {
          const sourceLeaves = leaves(source[namespace]);
          const targetLeaves = leaves(target[namespace]);

          expect(baseKeys(targetLeaves)).toEqual(baseKeys(sourceLeaves));
          expect(placeholdersByBaseKey(targetLeaves)).toEqual(placeholdersByBaseKey(sourceLeaves));
        });
      }
    });
  }
});
