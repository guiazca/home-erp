/**
 * Builds the list of free offers the owner can see, each with its claim eligibility.
 *
 * Pure function only: no I/O, no network, no sessions. Every offer stays visible,
 * including the ones that cannot be claimed, so the owner sees why. The eligibility
 * result decides whether a claim may be attempted at all.
 */

import { evaluateClaimEligibility, type ClaimEligibility } from './claim-eligibility';
import type { FreeOffer } from './free-offer';

export interface ClaimPlanInput {
  /** Offer keys (`supplier:supplierId`) the account already owns. */
  ownedKeys: ReadonlySet<string>;
  now: Date;
}

export interface ClaimPlanItem {
  offer: FreeOffer;
  eligibility: ClaimEligibility;
}

/**
 * Keeps the input order. Price and subscription are constants because classifySupplierOffer
 * already refused paid and subscription-only offers: a FreeOffer cannot be either.
 */
export function planClaims(offers: readonly FreeOffer[], input: ClaimPlanInput): ClaimPlanItem[] {
  return offers.map((offer) => ({
    offer,
    eligibility: evaluateClaimEligibility(
      {
        finalPriceCents: 0n,
        currency: offer.currency,
        requiresSubscription: false,
        endsAt: offer.endsAt,
        alreadyOwned: input.ownedKeys.has(offer.key),
      },
      input.now,
    ),
  }));
}
