/** Reads the store's public list of free games. The same rules as the API's adapter: free now, and normally paid. */

export const FEED_URL = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=PT&allowCountries=PT';

export interface Offer {
  /** The key the Home ERP uses for the same offer: `epic:<id>`. */
  key: string;
  title: string;
  url: string;
  endsAt: number;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const child = (value: unknown, key: string): unknown => (isObject(value) ? value[key] : undefined);

function currentEnd(element: Json, now: number): number | null {
  for (const group of list(child(element.promotions, 'promotionalOffers'))) {
    for (const window of list(group.promotionalOffers)) {
      const start = Date.parse(String(window.startDate));
      const end = Date.parse(String(window.endDate));
      if (start <= now && now < end) return end;
    }
  }
  return null;
}

function slugOf(element: Json): string | null {
  const mapped = (value: unknown) => list(value).find((mapping) => mapping.pageType === 'productHome')?.pageSlug;
  for (const candidate of [mapped(element.offerMappings), mapped(child(element.catalogNs, 'mappings')), element.productSlug]) {
    if (typeof candidate !== 'string') continue;
    const slug = candidate.replace(/\/home$/, '');
    if (/^[a-z0-9][a-z0-9_-]*(\/[a-z0-9_-]+)*$/i.test(slug)) return slug;
  }
  return null;
}

/** Throws when the answer is not the store's list, so "the store changed" never reads as "no free games". */
export function parseFeed(payload: unknown, now: number): Offer[] {
  const elements = child(child(child(child(payload, 'data'), 'Catalog'), 'searchStore'), 'elements');
  if (!Array.isArray(elements)) throw new Error('unexpected store answer');

  const offers = new Map<string, Offer>();
  for (const element of list(elements)) {
    const price = child(element.price, 'totalPrice');
    const original = child(price, 'originalPrice');
    if (child(price, 'discountPrice') !== 0 || typeof original !== 'number' || original <= 0) continue;
    const endsAt = currentEnd(element, now);
    const slug = slugOf(element);
    if (endsAt === null || slug === null || typeof element.id !== 'string' || typeof element.title !== 'string') continue;
    const isBundle = element.offerType === 'BUNDLE' || list(element.categories).some((category) => category.path === 'bundles');
    const key = `epic:${element.id}`;
    offers.set(key, { key, title: element.title, url: `https://store.epicgames.com/en-US/${isBundle ? 'bundles' : 'p'}/${slug}`, endsAt });
  }
  return [...offers.values()];
}
