import { describe, expect, it } from 'vitest';

import { normalizeWishlistTitle, WISHLIST_TITLE_MAX_LENGTH } from './wishlist-title';

describe('normalizeWishlistTitle', () => {
  it('trims and collapses spaces, keeping the title as typed', () => {
    expect(normalizeWishlistTitle('  Synthetic   Game  ')).toEqual({ title: 'Synthetic Game', titleKey: 'synthetic game' });
  });

  it('gives the same key to the same game in another case', () => {
    expect(normalizeWishlistTitle('SYNTHETIC game')?.titleKey).toBe(normalizeWishlistTitle('synthetic Game')?.titleKey);
  });

  it('refuses empty, blank, non-text and too long titles', () => {
    expect(normalizeWishlistTitle('')).toBeNull();
    expect(normalizeWishlistTitle('   ')).toBeNull();
    expect(normalizeWishlistTitle(42)).toBeNull();
    expect(normalizeWishlistTitle(undefined)).toBeNull();
    expect(normalizeWishlistTitle('x'.repeat(WISHLIST_TITLE_MAX_LENGTH + 1))).toBeNull();
  });

  it('accepts a title of exactly the maximum length', () => {
    expect(normalizeWishlistTitle('x'.repeat(WISHLIST_TITLE_MAX_LENGTH))?.title).toHaveLength(WISHLIST_TITLE_MAX_LENGTH);
  });
});
