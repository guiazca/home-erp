/** Title of a game in a person's wishlist: trimmed, inner spaces collapsed, 1 to 200 characters. */
export const WISHLIST_TITLE_MAX_LENGTH = 200;

export interface WishlistTitle {
  /** Shown to the person, as they typed it (spaces tidied). */
  title: string;
  /** Used to tell that two titles are the same game; the same person cannot list it twice. */
  titleKey: string;
}

/** Returns null when the title cannot be used, so the caller can answer with a message code. */
export function normalizeWishlistTitle(input: unknown): WishlistTitle | null {
  if (typeof input !== 'string') return null;
  const title = input.replace(/\s+/g, ' ').trim();
  if (title.length === 0 || title.length > WISHLIST_TITLE_MAX_LENGTH) return null;
  return { title, titleKey: title.toLocaleLowerCase('en-US') };
}
