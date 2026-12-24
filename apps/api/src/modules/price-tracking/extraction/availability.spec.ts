import { describe, expect, it } from 'vitest';
import { mapAvailability } from './availability';

describe('mapAvailability (schema.org values to a closed set)', () => {
  it.each([
    ['https://schema.org/InStock', 'IN_STOCK'],
    ['http://schema.org/LimitedAvailability', 'IN_STOCK'],
    ['InStock', 'IN_STOCK'],
    ['https://schema.org/OutOfStock', 'OUT_OF_STOCK'],
    ['https://schema.org/SoldOut', 'OUT_OF_STOCK'],
    ['https://schema.org/Discontinued', 'OUT_OF_STOCK'],
    ['https://schema.org/PreOrder', 'PRE_ORDER'],
    ['https://schema.org/BackOrder', 'PRE_ORDER'],
    ['https://schema.org/SomethingNew', 'UNKNOWN'],
    [undefined, 'UNKNOWN'],
    ['', 'UNKNOWN'],
  ])('maps %s to %s', (raw, expected) => {
    expect(mapAvailability(raw)).toBe(expected);
  });
});
