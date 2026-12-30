import { decodeEntities, scanHtml } from '../../../shared/html';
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

const MAX_JSON_DEPTH = 40;

type Attrs = Record<string, string>;

/** The tags and the JSON-LD blocks of a page, read in one pass so that a hostile page cannot hold the process. */
function readPage(html: string): { tags: Attrs[]; blocks: string[] } {
  const tags: Attrs[] = [];
  const blocks: string[] = [];
  for (const token of scanHtml(html)) {
    if (token.type === 'raw') {
      if (token.name === 'script' && token.attrs.type?.trim().toLowerCase() === 'application/ld+json') blocks.push(token.content);
    } else if (token.type === 'tag' && !token.closing && token.attrs.content !== undefined) {
      tags.push(token.attrs);
    }
  }
  return { tags, blocks };
}

/** Content of the first element whose attribute `key` equals `value`. */
function metaValue(tags: Attrs[], keys: Array<'property' | 'name' | 'itemprop'>, values: string[]): string | null {
  for (const value of values) {
    for (const tag of tags) {
      const matches = keys.some((k) => (tag[k] ?? '').toLowerCase() === value.toLowerCase());
      if (matches && tag.content) return decodeEntities(tag.content).trim();
    }
  }
  return null;
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** True for `Product`, `schema:Product` and `https://schema.org/Product`, alone or in a list. */
function hasType(node: Record<string, unknown>, ...wanted: string[]): boolean {
  return toArray<unknown>(node['@type']).some(
    (t) => typeof t === 'string' && wanted.includes(t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf(':')) + 1)),
  );
}

function isProductNode(node: unknown): node is Record<string, unknown> {
  return !!node && typeof node === 'object' && hasType(node as Record<string, unknown>, 'Product', 'ProductGroup');
}

/** The objects of a JSON-LD block that may hold the product: the roots, `@graph` and `mainEntity`. */
function collectNodes(value: unknown, out: unknown[], depth = 0): unknown[] {
  if (depth > MAX_JSON_DEPTH) return out;
  if (Array.isArray(value)) {
    for (const item of value) collectNodes(item, out, depth + 1);
  } else if (value && typeof value === 'object') {
    out.push(value);
    const node = value as { '@graph'?: unknown; mainEntity?: unknown };
    collectNodes(node['@graph'], out, depth + 1);
    collectNodes(node.mainEntity, out, depth + 1);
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

type Node = Record<string, unknown>;

const objects = (value: unknown): Node[] => toArray<unknown>(value).filter((v): v is Node => !!v && typeof v === 'object');

const hasPrice = (offer: Node): boolean =>
  offer.price !== undefined || offer.lowPrice !== undefined || objects(offer.priceSpecification).some((s) => s.price !== undefined);

/** The first offer with a price: of the product itself, else of its variants (a ProductGroup). */
function offerFrom(product: Node): Node | null {
  const own = objects(product.offers);
  const variants = objects(product.hasVariant).flatMap((variant) => objects(variant.offers));
  return own.find(hasPrice) ?? variants.find(hasPrice) ?? own[0] ?? variants[0] ?? null;
}

/** Price and currency of an offer, from the offer itself or from its price specification. */
function priceOf(offer: Node): { price: unknown; currency: unknown } {
  const direct = offer.price ?? offer.lowPrice;
  if (direct !== undefined) return { price: direct, currency: offer.priceCurrency };
  const spec = objects(offer.priceSpecification).find((s) => s.price !== undefined);
  return { price: spec?.price, currency: spec?.priceCurrency ?? offer.priceCurrency };
}

/** A price of zero is a placeholder of pages without stock or without a price, never an offer. */
function positivePrice(raw: unknown): string | null {
  const price = normalizePrice(typeof raw === 'number' ? numberPriceText(raw) : typeof raw === 'string' ? raw : null);
  return price === '0' ? null : price;
}

function fromJsonLd(blocks: string[]): Partial<ProductData> | null {
  const nodes: unknown[] = [];
  for (const block of blocks) {
    try {
      collectNodes(JSON.parse(block), nodes);
    } catch {
      // A broken block is ignored; the other blocks and the meta tags still count.
    }
  }
  const product = nodes.find(isProductNode);
  if (!product) return null;

  const offer = offerFrom(product);
  const { price: rawPrice, currency: rawCurrency } = offer ? priceOf(offer) : { price: undefined, currency: undefined };
  return {
    name: typeof product.name === 'string' ? decodeEntities(product.name).trim() : null,
    imageUrl: imageFrom(product.image),
    price: positivePrice(rawPrice),
    currency: typeof rawCurrency === 'string' && /^[a-zA-Z]{3}$/.test(rawCurrency) ? rawCurrency.toUpperCase() : null,
    availability: mapAvailability(offer && typeof offer.availability === 'string' ? offer.availability : undefined),
  };
}

function fromMeta(tags: Attrs[]): Partial<ProductData> {
  const currency = metaValue(tags, ['property', 'itemprop'], ['product:price:currency', 'og:price:currency', 'priceCurrency']);
  return {
    name: metaValue(tags, ['property', 'itemprop'], ['og:title', 'name']),
    imageUrl: metaValue(tags, ['property', 'itemprop'], ['og:image', 'image']),
    price: positivePrice(metaValue(tags, ['property', 'itemprop'], ['product:price:amount', 'og:price:amount', 'price'])),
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
  const { tags, blocks } = readPage(html);
  const ld = fromJsonLd(blocks);
  const meta = fromMeta(tags);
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
