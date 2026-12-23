import { describe, expect, it, vi } from 'vitest';
import { catalogRecord } from './catalog-record';

describe('catalogRecord: values are read from the catalog when used, never before', () => {
  it('does not read the catalog when the record is built (i18next may not be ready yet)', () => {
    const text = vi.fn((key: string) => `texto ${key}`);
    catalogRecord(['A', 'B'], text);
    expect(text).not.toHaveBeenCalled();
  });

  it('reads each value at the moment it is used, so a locale change applies', () => {
    let language = 'pt';
    const labels = catalogRecord(['OK'] as const, (key) => `${key}-${language}`);
    expect(labels.OK).toBe('OK-pt');
    language = 'en';
    expect(labels.OK).toBe('OK-en');
  });

  it('exposes exactly the given keys, in order, as enumerable properties', () => {
    const record = catalogRecord(['PAID', 'OVERDUE', 'FORECAST'] as const, (key) => key.toLowerCase());
    expect(Object.keys(record)).toEqual(['PAID', 'OVERDUE', 'FORECAST']);
    expect(record.OVERDUE).toBe('overdue');
  });

  it('builds an empty record from no keys', () => {
    expect(Object.keys(catalogRecord([] as const, () => 'x'))).toEqual([]);
  });
});
