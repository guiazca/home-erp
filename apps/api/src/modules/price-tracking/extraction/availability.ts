export type Availability = 'IN_STOCK' | 'OUT_OF_STOCK' | 'PRE_ORDER' | 'UNKNOWN';

/**
 * Maps schema.org ItemAvailability values, or free text such as "out of stock",
 * to a closed set. Anything not recognised is UNKNOWN, never a guess.
 */
export function mapAvailability(raw: string | null | undefined): Availability {
  if (!raw) return 'UNKNOWN';
  const key = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (key.includes('instock') || key.includes('limitedavailability')) return 'IN_STOCK';
  if (key.includes('outofstock') || key.includes('soldout') || key.includes('discontinued')) return 'OUT_OF_STOCK';
  if (key.includes('preorder') || key.includes('presale') || key.includes('backorder')) return 'PRE_ORDER';
  return 'UNKNOWN';
}
