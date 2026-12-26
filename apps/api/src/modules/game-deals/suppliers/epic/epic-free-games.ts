import { classifySupplierOffer, dedupeFreeOffers, type FreeOffer, type SupplierOffer } from '../../domain/free-offer';

/**
 * Epic Games Store adapter: reads the current free-game promotions and maps them
 * to the domain model. It only reads public catalogue data. It never logs in,
 * never claims a game and never touches an account.
 *
 * The endpoint is not a documented public API. It is used by the store itself,
 * so it may change without notice. The URL is a parameter so tests can inject
 * a fake fetcher, and a changed response surfaces as 'invalid-payload'.
 */

export const EPIC_FREE_GAMES_URL =
  'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=pt-PT&country=PT&allowCountries=PT';

const EPIC_PRODUCT_URL = 'https://store.epicgames.com/p/';

export type FetchJson = (url: string) => Promise<unknown>;

export type EpicFetchResult = { status: 'ok'; offers: FreeOffer[] } | { status: 'unavailable'; reason: 'network' | 'invalid-payload' };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readElements(payload: unknown): unknown[] | null {
  if (!isObject(payload) || !isObject(payload.data)) return null;
  const catalog = payload.data.Catalog;
  if (!isObject(catalog) || !isObject(catalog.searchStore)) return null;
  const elements = catalog.searchStore.elements;
  return Array.isArray(elements) ? elements : null;
}

/** Returns the window that is active at `now`, or null when no current promotion applies. */
function activeWindow(element: Json, now: Date): { startsAt: Date; endsAt: Date } | null {
  if (!isObject(element.promotions) || !Array.isArray(element.promotions.promotionalOffers)) return null;

  for (const group of element.promotions.promotionalOffers) {
    if (!isObject(group) || !Array.isArray(group.promotionalOffers)) continue;
    for (const entry of group.promotionalOffers) {
      if (!isObject(entry) || typeof entry.startDate !== 'string' || typeof entry.endDate !== 'string') continue;
      const startsAt = new Date(entry.startDate);
      const endsAt = new Date(entry.endDate);
      if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) continue;
      if (startsAt.getTime() <= now.getTime() && now.getTime() < endsAt.getTime()) {
        return { startsAt, endsAt };
      }
    }
  }
  return null;
}

function isIntegerValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

/** Maps one catalogue element to a supplier offer, or null when it is malformed or not current. */
function toSupplierOffer(element: unknown, now: Date): SupplierOffer | null {
  if (!isObject(element)) return null;
  if (typeof element.id !== 'string' || typeof element.title !== 'string') return null;
  if (typeof element.productSlug !== 'string') return null;
  if (!isObject(element.price) || !isObject(element.price.totalPrice)) return null;

  const total = element.price.totalPrice;
  const original = total.originalPrice;
  const final = total.discountPrice;
  const currency = total.currencyCode;
  if (!isIntegerValue(original) || !isIntegerValue(final) || typeof currency !== 'string') return null;

  const window = activeWindow(element, now);
  if (!window) return null;

  return {
    supplier: 'epic',
    supplierId: element.id,
    title: element.title,
    url: `${EPIC_PRODUCT_URL}${element.productSlug}`,
    // Integers from JSON, converted once at the boundary. Money is never computed with number.
    originalPriceCents: BigInt(original),
    finalPriceCents: BigInt(final),
    currency,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    // Epic's free games are kept permanently once claimed. Assumption: the catalogue does
    // not mark trials or time-limited access in this payload, so they are not distinguished yet.
    entitlement: 'permanent',
    requiresSubscription: false,
  };
}

export async function fetchEpicFreeGames(fetchJson: FetchJson, now: Date, url: string = EPIC_FREE_GAMES_URL): Promise<EpicFetchResult> {
  let payload: unknown;
  try {
    payload = await fetchJson(url);
  } catch {
    return { status: 'unavailable', reason: 'network' };
  }

  const elements = readElements(payload);
  if (!elements) {
    return { status: 'unavailable', reason: 'invalid-payload' };
  }

  const free: FreeOffer[] = [];
  for (const element of elements) {
    const supplierOffer = toSupplierOffer(element, now);
    if (!supplierOffer) continue;
    const classified = classifySupplierOffer(supplierOffer, now);
    if (classified.status === 'free') free.push(classified.offer);
  }

  return { status: 'ok', offers: dedupeFreeOffers(free) };
}
