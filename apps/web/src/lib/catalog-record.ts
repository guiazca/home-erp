/**
 * A record whose values are read from the catalog each time they are used, not when
 * the module loads: a locale change applies, and nothing is read before i18next is ready.
 */
export function catalogRecord<K extends string, V>(keys: readonly K[], text: (key: K) => V): Record<K, V> {
  const record = {} as Record<K, V>;
  for (const key of keys) {
    Object.defineProperty(record, key, { enumerable: true, get: () => text(key) });
  }
  return record;
}
