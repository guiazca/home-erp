/**
 * Eligibility rules that decide whether an automatic claim may be attempted.
 *
 * Pure function only: no I/O, no network, no session or credential handling.
 * Money is compared as integer cents (bigint), never as float or number.
 * A blocked result means the claim must not be attempted at all.
 */

export interface ClaimCandidate {
  finalPriceCents: bigint;
  currency: string;
  requiresSubscription: boolean;
  endsAt: Date | null;
  alreadyOwned: boolean;
}

export type ClaimBlockReason =
  | 'not-free'
  | 'subscription-required'
  | 'expired'
  | 'already-owned'
  | 'unsupported-currency';

export type ClaimEligibility = { status: 'eligible' } | { status: 'blocked'; reason: ClaimBlockReason };

/**
 * Checks the rules in a fixed order and returns the first one that blocks the claim.
 * The order is deliberate: a paid offer is reported as paid even if it also needs a subscription.
 */
export function evaluateClaimEligibility(candidate: ClaimCandidate, now: Date): ClaimEligibility {
  if (candidate.finalPriceCents !== 0n) {
    return { status: 'blocked', reason: 'not-free' };
  }

  if (candidate.requiresSubscription) {
    return { status: 'blocked', reason: 'subscription-required' };
  }

  if (candidate.endsAt && candidate.endsAt.getTime() <= now.getTime()) {
    return { status: 'blocked', reason: 'expired' };
  }

  if (candidate.alreadyOwned) {
    return { status: 'blocked', reason: 'already-owned' };
  }

  if (candidate.currency !== 'EUR') {
    return { status: 'blocked', reason: 'unsupported-currency' };
  }

  return { status: 'eligible' };
}
