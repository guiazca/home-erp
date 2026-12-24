import { describe, expect, it } from 'vitest';
import { classifyOfferKind, type OfferFacts } from './offer-kind';

function facts(overrides: Partial<OfferFacts> = {}): OfferFacts {
  return {
    finalPriceCents: 0n,
    requiresSubscription: false,
    isFreeToPlay: false,
    isTrial: false,
    contentKind: 'game',
    ...overrides,
  };
}

describe('classifyOfferKind', () => {
  it('classifies a free base game as free to keep', () => {
    expect(classifyOfferKind(facts())).toBe('free-to-keep');
  });

  it('classifies a paid offer as paid, even when it also needs a subscription', () => {
    expect(classifyOfferKind(facts({ finalPriceCents: 1999n, requiresSubscription: true }))).toBe('paid');
  });

  it('classifies an offer that needs an active subscription as subscription', () => {
    expect(classifyOfferKind(facts({ requiresSubscription: true }))).toBe('subscription');
  });

  it('classifies a free weekend or trial as trial', () => {
    expect(classifyOfferKind(facts({ isTrial: true }))).toBe('trial');
  });

  it('classifies a permanently free game as free-to-play', () => {
    expect(classifyOfferKind(facts({ isFreeToPlay: true }))).toBe('free-to-play');
  });

  it('classifies free DLC and add-ons separately from base games', () => {
    expect(classifyOfferKind(facts({ contentKind: 'dlc' }))).toBe('dlc');
  });

  it('classifies bundles separately from base games', () => {
    expect(classifyOfferKind(facts({ contentKind: 'bundle' }))).toBe('bundle');
  });

  it('keeps the first matching kind: subscription wins over trial and free-to-play', () => {
    expect(classifyOfferKind(facts({ requiresSubscription: true, isTrial: true, isFreeToPlay: true }))).toBe(
      'subscription',
    );
  });
});
