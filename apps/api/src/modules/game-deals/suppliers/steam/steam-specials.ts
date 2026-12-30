import { classifySupplierOffer, dedupeFreeOffers, type FreeOffer, type SupplierOffer } from '../../domain/free-offer';
import type { SupplierReadResult } from '../refresh-supplier';

/**
 * Steam adapter: reads the games Steam puts on sale on its front page and keeps the ones that cost
 * nothing now. It only reads public storefront data. It never logs in, never claims a game and never
 * touches an account.
 *
 * The endpoint is not documented by Steam and may change without notice; a changed answer surfaces
 * as 'invalid-payload'. It shows only what Steam features, so a free game not on the front page is
 * not seen. Prices come in euros for Portugal (cc=pt).
 */

export const STEAM_FEATURED_URL = 'https://store.steampowered.com/api/featuredcategories?cc=pt&l=portuguese';

const STEAM_STORE_URL = 'https://store.steampowered.com';

export type FetchJson = (url: string) => Promise<unknown>;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSpecialItems(payload: unknown): unknown[] | null {
  if (!isObject(payload) || !isObject(payload.specials)) return null;
  return Array.isArray(payload.specials.items) ? payload.specials.items : null;
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Maps one front-page item to a supplier offer, or null when it is malformed. */
function toSupplierOffer(item: unknown): SupplierOffer | null {
  if (!isObject(item)) return null;
  // 0 is a game. Packages (1) and bundles (2) number their ids apart, so theirs would link to another game.
  if (item.type !== undefined && item.type !== 0) return null;
  if (!Number.isInteger(item.id) || (item.id as number) <= 0) return null;
  if (typeof item.name !== 'string' || typeof item.currency !== 'string') return null;
  if (!isWholeNumber(item.original_price) || !isWholeNumber(item.final_price)) return null;

  // Steam gives the end of the discount in seconds since the Unix epoch; 0 or missing means unknown.
  const expiration = item.discount_expiration;
  const end = isWholeNumber(expiration) && expiration > 0 ? new Date(expiration * 1000) : null;
  // A number beyond what a date can hold would make the database refuse the whole read.
  const endsAt = end && !Number.isNaN(end.getTime()) ? end : null;

  return {
    supplier: 'steam',
    supplierId: String(item.id),
    title: item.name,
    url: `${STEAM_STORE_URL}/app/${String(item.id)}`,
    // Integers from JSON, converted once at the boundary. Money is never computed with number.
    originalPriceCents: BigInt(item.original_price),
    finalPriceCents: BigInt(item.final_price),
    currency: item.currency,
    startsAt: null,
    endsAt,
    // Assumption: a free Steam item on sale is kept when the account claims it, like Epic's free games.
    entitlement: 'permanent',
    requiresSubscription: false,
  };
}

export async function fetchSteamFreeGames(fetchJson: FetchJson, now: Date, url: string = STEAM_FEATURED_URL): Promise<SupplierReadResult> {
  let payload: unknown;
  try {
    payload = await fetchJson(url);
  } catch {
    return { status: 'unavailable', reason: 'network' };
  }

  const items = readSpecialItems(payload);
  if (!items) {
    return { status: 'unavailable', reason: 'invalid-payload' };
  }

  const free: FreeOffer[] = [];
  let understood = 0;
  for (const item of items) {
    const supplierOffer = toSupplierOffer(item);
    if (!supplierOffer) continue;
    understood += 1;
    const classified = classifySupplierOffer(supplierOffer, now);
    if (classified.status === 'free') free.push(classified.offer);
  }

  // Steam usually gives nothing away, so "none is free" must be told apart from an answer nobody understood.
  return { status: 'ok', offers: dedupeFreeOffers(free), confirmedEmpty: free.length === 0 && understood > 0 };
}
