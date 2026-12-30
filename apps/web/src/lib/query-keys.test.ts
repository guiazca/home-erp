// Issue #620: the keys live in one place, and the prefix of a resource reaches everything of it.
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { queryKeys } from './query-keys';

type Key = readonly unknown[];
type Entry = Key | ((...args: string[]) => Key) | { [name: string]: Entry };

/** Every key of a resource; the parameters of a function are filled with distinct names. */
function keysOf(entry: Entry, path: string): { path: string; key: Key }[] {
  if (typeof entry === 'function') return [{ path, key: entry(...Array.from({ length: entry.length }, (_, i) => `${path}#${i}`)) }];
  if (Array.isArray(entry)) return [{ path, key: entry as Key }];
  return Object.entries(entry as Record<string, Entry>).flatMap(([name, inner]) => keysOf(inner, `${path}.${name}`));
}

const resources = Object.entries(queryKeys as unknown as Record<string, Record<string, Entry>>);

describe('query keys', () => {
  it.each(resources)('%s: invalidating `all` reaches every key of the resource', async (name, resource) => {
    const keys = keysOf(resource, name);
    // One root per resource: nothing of it can be left out of a wide invalidation.
    expect(new Set(keys.map(({ key }) => key[0])).size).toBe(1);
    if (!('all' in resource)) return;
    const client = new QueryClient();
    for (const { key } of keys) client.setQueryData(key, 'old');
    await client.invalidateQueries({ queryKey: resource.all as Key });
    for (const { path, key } of keys) expect(client.getQueryState(key)?.isInvalidated, path).toBe(true);
    client.clear();
  });

  it('puts every parameter in the key, so two different reads never share an answer', () => {
    for (const [name, resource] of resources)
      for (const { path, key } of keysOf(resource, name)) {
        const inKey = key.filter((part) => typeof part === 'string' && part.startsWith(`${path}#`));
        const entry = path
          .split('.')
          .slice(1)
          .reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], resource);
        expect(inKey.length, path).toBe(typeof entry === 'function' ? entry.length : 0);
      }
  });

  it('has no two entries with the same key, and no root shared by two resources', () => {
    const all = resources.flatMap(([name, resource]) => keysOf(resource, name));
    expect(new Set(all.map(({ key }) => JSON.stringify(key))).size).toBe(all.length);
    const roots = resources.map(([name, resource]) => keysOf(resource, name)[0]!.key[0]);
    expect(new Set(roots).size).toBe(resources.length);
  });
});
