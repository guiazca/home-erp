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

export type RejectionReason = 'not-free' | 'expired' | 'invalid-dates' | 'subscription-only';

export interface FreeOffer {
  key: string;
  supplier: string;
  supplierId: string;
  title: string;
  url: string;
  kind: FreeOfferKind;
  startsAt: Date | null;
  endsAt: Date | null;
}

export type ClassificationResult =
  | { status: 'free'; offer: FreeOffer }
  | { status: 'rejected'; reason: RejectionReason };

export function classifySupplierOffer(offer: SupplierOffer, now: Date): ClassificationResult {
  if (offer.finalPriceCents !== 0n) {
    return { status: 'rejected', reason: 'not-free' };
  }

  if (offer.startsAt && offer.endsAt && offer.endsAt.getTime() <= offer.startsAt.getTime()) {
    return { status: 'rejected', reason: 'invalid-dates' };
  }

  if (offer.endsAt && offer.endsAt.getTime() <= now.getTime()) {
    return { status: 'rejected', reason: 'expired' };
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
