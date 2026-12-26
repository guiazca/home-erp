import { normalizePrice, numberPriceText } from './price';
import { type Availability, mapAvailability } from './availability';

export type ProductData = {
  name: string | null;
  imageUrl: string | null;
  price: string | null;
  currency: string | null;
  availability: Availability;
  source: 'json-ld' | 'meta';
};

const LD_JSON = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
const TAG = /<[a-zA-Z][^>]*>/g;
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

type Attrs = Record<string, string>;

function parseTags(html: string): Attrs[] {
  const tags = html.match(TAG) ?? [];
  return tags.map((tag) => {
    const attrs: Attrs = {};
    for (const m of tag.matchAll(ATTR)) {
      const key = m[1];
      if (key) attrs[key.toLowerCase()] = m[2] ?? m[3] ?? '';
    }
    return attrs;
  });
}

/** Content of the first element whose attribute `key` equals `value`. */
function metaValue(tags: Attrs[], keys: Array<'property' | 'name' | 'itemprop'>, values: string[]): string | null {
  for (const value of values) {
    for (const tag of tags) {
      const matches = keys.some((k) => (tag[k] ?? '').toLowerCase() === value.toLowerCase());
      if (matches && tag.content) return tag.content.trim();
    }
  }
  return null;
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function isProductNode(node: unknown): node is Record<string, unknown> {
  if (!node || typeof node !== 'object') return false;
  const type = (node as { '@type'?: unknown })['@type'];
  return toArray<unknown>(type).some((t) => t === 'Product' || t === 'ProductGroup');
}

function collectNodes(value: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    for (const item of value) collectNodes(item, out);
  } else if (value && typeof value === 'object') {
    out.push(value);
    collectNodes((value as { '@graph'?: unknown })['@graph'], out);
  }
  return out;
}

/**
 * Resolves an image against the page URL and keeps only http(s) URLs; anything else is dropped.
 * Without a page URL a relative image cannot be resolved, so it is dropped too.
 */
function safeImageUrl(raw: string | null, pageUrl: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, pageUrl);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function imageFrom(value: unknown): string | null {
  for (const item of toArray<unknown>(value)) {
    if (typeof item === 'string' && item.trim()) return item.trim();
    if (item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string') {
      return (item as { url: string }).url;
    }
  }
  return null;
}

function offerFrom(product: Record<string, unknown>): Record<string, unknown> | null {
  const offers = toArray<Record<string, unknown>>(product.offers as Record<string, unknown>);
  const withPrice = offers.find((o) => o && (o.price !== undefined || o.lowPrice !== undefined));
  return withPrice ?? offers[0] ?? null;
}

function fromJsonLd(html: string): Partial<ProductData> | null {
  const nodes: unknown[] = [];
  for (const m of html.matchAll(LD_JSON)) {
    try {
      collectNodes(JSON.parse(m[1] ?? 'null'), nodes);
    } catch {
      // A broken block is ignored; the other blocks and the meta tags still count.
    }
  }
  const product = nodes.find(isProductNode);
  if (!product) return null;

  const offer = offerFrom(product);
  const rawPrice = offer ? (offer.price ?? offer.lowPrice) : undefined;
  const rawCurrency = offer && typeof offer.priceCurrency === 'string' ? offer.priceCurrency : null;
  return {
    name: typeof product.name === 'string' ? product.name.trim() : null,
    imageUrl: imageFrom(product.image),
    price: normalizePrice(typeof rawPrice === 'number' ? numberPriceText(rawPrice) : typeof rawPrice === 'string' ? rawPrice : null),
    currency: rawCurrency && /^[a-zA-Z]{3}$/.test(rawCurrency) ? rawCurrency.toUpperCase() : null,
    availability: mapAvailability(offer && typeof offer.availability === 'string' ? offer.availability : undefined),
  };
}

function fromMeta(html: string): Partial<ProductData> {
  const tags = parseTags(html);
  const currency = metaValue(tags, ['property', 'itemprop'], ['product:price:currency', 'og:price:currency', 'priceCurrency']);
  return {
    name: metaValue(tags, ['property', 'itemprop'], ['og:title', 'name']),
    imageUrl: metaValue(tags, ['property', 'itemprop'], ['og:image', 'image']),
    price: normalizePrice(metaValue(tags, ['property', 'itemprop'], ['product:price:amount', 'og:price:amount', 'price'])),
    currency: currency && /^[a-zA-Z]{3}$/.test(currency) ? currency.toUpperCase() : null,
    availability: mapAvailability(metaValue(tags, ['property', 'itemprop'], ['product:availability', 'og:availability', 'availability'])),
  };
}

/**
 * Reads product data from a public HTML page: JSON-LD (schema.org Product and Offer)
 * first, then meta and itemprop attributes for whatever is still missing.
 * Returns null when the page carries no product name, price or image.
 */
export function extractProduct(html: string, pageUrl?: string): ProductData | null {
  const ld = fromJsonLd(html);
  const meta = fromMeta(html);
  // The price and its currency always come from the same source: a currency from one
  // source must never label a price from another. JSON-LD wins only when it has a price.
  const priced = ld && ld.price ? ld : meta;
  const merged = {
    name: ld?.name ?? meta.name ?? null,
    imageUrl: safeImageUrl(ld?.imageUrl ?? meta.imageUrl ?? null, pageUrl),
    price: priced.price ?? null,
    currency: priced.currency ?? null,
    availability: (ld?.availability && ld.availability !== 'UNKNOWN' ? ld.availability : meta.availability) ?? 'UNKNOWN',
  };
  if (!merged.name && !merged.price && !merged.imageUrl) return null;
  // The source names where the price came from, not where the first field did.
  return { ...merged, source: ld?.price ? 'json-ld' : 'meta' };
}
