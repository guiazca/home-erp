import { describe, expect, it } from 'vitest';
import { FISCAL_CATALOGUE, FISCAL_COUNTRIES } from './fiscal-catalogue';

describe('fiscal catalogue (reference data, no amounts, no display text)', () => {
  it('has unique, lower-case ids that the idempotency key can use', () => {
    const ids = FISCAL_CATALOGUE.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('only lists Brazil and Portugal, and every month is 1–12 or unknown', () => {
    for (const o of FISCAL_CATALOGUE) {
      expect(FISCAL_COUNTRIES).toContain(o.country);
      if (o.approxMonth !== null) expect(o.approxMonth).toBeGreaterThanOrEqual(1);
      if (o.approxMonth !== null) expect(o.approxMonth).toBeLessThanOrEqual(12);
    }
  });

  it('has a check date for every entry and no free text', () => {
    for (const o of FISCAL_CATALOGUE) {
      expect(o.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Object.keys(o).sort()).toEqual(['approxMonth', 'checkedOn', 'country', 'id', 'scope']);
    }
  });
});
