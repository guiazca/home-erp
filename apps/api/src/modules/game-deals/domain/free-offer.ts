/**
 * Domain rules for free-offer classification.
 *
 * Pure functions only: no I/O, no Prisma types, no network. Money is kept as
 * integer cents (bigint), never as float or number.
 */

export type FreeOfferKind = 'permanent' | 'temporary' | 'trial';

export type SupplierEntitlement = 'permanent' | 'temporary' | 'trial';

/** Normalised offer as reported by a supplier adapter (already mapped from raw data). */
export interface SupplierOffer {
  supplier: string;
  supplierId: string;
  title: string;
  url: string;
  originalPriceCents: bigint;
  finalPriceCents: bigint;
  currency: string;
  startsAt: Date | null;
  endsAt: Date | null;
  entitlement: SupplierEntitlement;
  requiresSubscription: boolean;
}

export type RejectionReason =
  'not-free' | 'not-started' | 'expired' | 'invalid-dates' | 'invalid-text' | 'subscription-only' | 'never-paid';

/** Column limits in the game_deals free-offer catalog migration (title VARCHAR(300), url VARCHAR(1000)). */
const MAX_TITLE_LENGTH = 300;
const MAX_URL_LENGTH = 1000;
/** The key is `supplier:supplierId` in VARCHAR(200). */
const MAX_SUPPLIER_ID_LENGTH = 190;
/** ISO 4217 code, stored in VARCHAR(3). */
const CURRENCY_CODE = /^[A-Z]{3}$/;

export interface FreeOffer {
  key: string;
  supplier: string;
  supplierId: string;
  title: string;
  url: string;
  kind: FreeOfferKind;
  /** Currency the store gave the offer in (ISO 4217). The price itself is always zero. */
  currency: string;
  startsAt: Date | null;
  endsAt: Date | null;
}

export type ClassificationResult = { status: 'free'; offer: FreeOffer } | { status: 'rejected'; reason: RejectionReason };

function isStorableText({ supplierId, title, url, currency }: SupplierOffer): boolean {
  // One value the database refuses would lose the whole read.
  if (supplierId.length === 0 || supplierId.length > MAX_SUPPLIER_ID_LENGTH) return false;
  if (supplierId.includes('\0') || title.includes('\0')) return false;
  if (title.length > MAX_TITLE_LENGTH) return false;
  if (url.length > MAX_URL_LENGTH) return false;
  if (!CURRENCY_CODE.test(currency)) return false;
  return url.startsWith('https://');
}

export function classifySupplierOffer(offer: SupplierOffer, now: Date): ClassificationResult {
  if (offer.finalPriceCents !== 0n) {
    return { status: 'rejected', reason: 'not-free' };
  }

  // Something that never had a price is a free game, not an offer.
  if (offer.originalPriceCents <= 0n) {
    return { status: 'rejected', reason: 'never-paid' };
  }

  if (offer.startsAt && offer.endsAt && offer.endsAt.getTime() <= offer.startsAt.getTime()) {
    return { status: 'rejected', reason: 'invalid-dates' };
  }

  if (offer.startsAt && offer.startsAt.getTime() > now.getTime()) {
    return { status: 'rejected', reason: 'not-started' };
  }

  if (offer.endsAt && offer.endsAt.getTime() <= now.getTime()) {
    return { status: 'rejected', reason: 'expired' };
  }

  if (!isStorableText(offer)) {
    return { status: 'rejected', reason: 'invalid-text' };
  }

  if (offer.requiresSubscription) {
    return { status: 'rejected', reason: 'subscription-only' };
  }

  return {
    status: 'free',
    offer: {
      key: `${offer.supplier}:${offer.supplierId}`,
      supplier: offer.supplier,
      supplierId: offer.supplierId,
      title: offer.title,
      url: offer.url,
      kind: offer.entitlement,
      currency: offer.currency,
      startsAt: offer.startsAt,
      endsAt: offer.endsAt,
    },
  };
}

/** Keeps one entry per key, the first one seen, so the same game is never notified twice. */
export function dedupeFreeOffers(offers: readonly FreeOffer[]): FreeOffer[] {
  const seen = new Set<string>();
  const result: FreeOffer[] = [];
  for (const offer of offers) {
    if (seen.has(offer.key)) continue;
    seen.add(offer.key);
    result.push(offer);
  }
  return result;
}
