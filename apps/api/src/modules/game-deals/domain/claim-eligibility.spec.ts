import { describe, expect, it } from 'vitest';
import { evaluateClaimEligibility, type ClaimCandidate } from './claim-eligibility';

const NOW = new Date('2026-12-24T12:00:00Z');

function candidate(overrides: Partial<ClaimCandidate> = {}): ClaimCandidate {
  return {
    finalPriceCents: 0n,
    currency: 'EUR',
    requiresSubscription: false,
    endsAt: new Date('2026-12-31T16:00:00Z'),
    alreadyOwned: false,
    ...overrides,
  };
}

describe('evaluateClaimEligibility', () => {
  it('allows a free offer with no extra cost', () => {
    expect(evaluateClaimEligibility(candidate(), NOW)).toEqual({ status: 'eligible' });
  });

  it('blocks an offer whose final price is above zero, so no paid purchase happens', () => {
    expect(evaluateClaimEligibility(candidate({ finalPriceCents: 1n }), NOW)).toEqual({
      status: 'blocked',
      reason: 'not-free',
    });
  });

  it('blocks an offer that needs an active subscription', () => {
    expect(evaluateClaimEligibility(candidate({ requiresSubscription: true }), NOW)).toEqual({
      status: 'blocked',
      reason: 'subscription-required',
    });
  });

  it('blocks an offer that has already ended', () => {
    expect(evaluateClaimEligibility(candidate({ endsAt: new Date('2026-12-23T16:00:00Z') }), NOW)).toEqual({
      status: 'blocked',
      reason: 'expired',
    });
  });

  it('blocks an offer that ends exactly now', () => {
    expect(evaluateClaimEligibility(candidate({ endsAt: NOW }), NOW)).toEqual({
      status: 'blocked',
      reason: 'expired',
    });
  });

  it('allows an offer without a published end date', () => {
    expect(evaluateClaimEligibility(candidate({ endsAt: null }), NOW)).toEqual({ status: 'eligible' });
  });

  it('blocks a game the account already owns, so no duplicate claim is attempted', () => {
    expect(evaluateClaimEligibility(candidate({ alreadyOwned: true }), NOW)).toEqual({
      status: 'blocked',
      reason: 'already-owned',
    });
  });

  it('blocks a non-EUR offer until currency handling is defined', () => {
    expect(evaluateClaimEligibility(candidate({ currency: 'USD' }), NOW)).toEqual({
      status: 'blocked',
      reason: 'unsupported-currency',
    });
  });

  it('reports the first failing rule when several apply', () => {
    expect(evaluateClaimEligibility(candidate({ finalPriceCents: 500n, requiresSubscription: true, alreadyOwned: true }), NOW)).toEqual({
      status: 'blocked',
      reason: 'not-free',
    });
  });
});
