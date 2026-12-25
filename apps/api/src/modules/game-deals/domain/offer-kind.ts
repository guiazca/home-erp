/**
 * Classifies what kind of offer a store listing is, so the UI and the claim rules
 * can tell a free game to keep apart from a trial, a subscription perk or a DLC.
 *
 * Pure function only: no I/O, no network. Money is compared as integer cents (bigint).
 * Checks run in a fixed order and the first match wins.
 */

export type OfferContentKind = 'game' | 'dlc' | 'bundle';

export interface OfferFacts {
  finalPriceCents: bigint;
  requiresSubscription: boolean;
  isFreeToPlay: boolean;
  isTrial: boolean;
  contentKind: OfferContentKind;
}

export type OfferKind = 'paid' | 'subscription' | 'trial' | 'free-to-play' | 'dlc' | 'bundle' | 'free-to-keep';

export function classifyOfferKind(facts: OfferFacts): OfferKind {
  if (facts.finalPriceCents !== 0n) {
    return 'paid';
  }

  if (facts.requiresSubscription) {
    return 'subscription';
  }

  if (facts.isTrial) {
    return 'trial';
  }

  if (facts.isFreeToPlay) {
    return 'free-to-play';
  }

  if (facts.contentKind === 'dlc') {
    return 'dlc';
  }

  if (facts.contentKind === 'bundle') {
    return 'bundle';
  }

  return 'free-to-keep';
}
