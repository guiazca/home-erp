import { describe, expect, it } from 'vitest';

import type { FreeOffer } from './free-offer';
import { evaluateFreeOfferAlert, offerAlertKey } from './offer-alert';

const NOW = new Date('2026-12-25T12:00:00Z');
const HOUR = 60 * 60 * 1000;

function offer(overrides: Partial<FreeOffer> = {}): FreeOffer {
  return {
    key: 'epic:synthetic-a',
    supplier: 'epic',
    supplierId: 'synthetic-a',
    title: 'Synthetic A',
    url: 'https://store.example.test/p/synthetic-a',
    kind: 'permanent',
    currency: 'EUR',
    startsAt: new Date('2026-12-20T16:00:00Z'),
    endsAt: new Date('2027-01-10T16:00:00Z'),
    ...overrides,
  };
}

describe('evaluateFreeOfferAlert', () => {
  it('announces a free offer that has never been alerted', () => {
    const decision = evaluateFreeOfferAlert({ offer: offer(), now: NOW, alreadyAlertedKeys: new Set() });

    expect(decision).toEqual({ status: 'alert', reason: 'new-free-offer', key: offerAlertKey(offer(), 'new-free-offer') });
  });

  it('does not repeat an alert already sent for the same offer and reason', () => {
    const key = offerAlertKey(offer(), 'new-free-offer');
    const decision = evaluateFreeOfferAlert({ offer: offer(), now: NOW, alreadyAlertedKeys: new Set([key]) });

    expect(decision).toEqual({ status: 'skip', reason: 'duplicate', key });
  });

  it('warns once when a temporary offer ends within 24 hours', () => {
    const endingSoon = offer({ kind: 'temporary', endsAt: new Date(NOW.getTime() + 12 * HOUR) });
    const decision = evaluateFreeOfferAlert({ offer: endingSoon, now: NOW, alreadyAlertedKeys: new Set() });

    expect(decision).toEqual({ status: 'alert', reason: 'expiring-soon', key: offerAlertKey(endingSoon, 'expiring-soon') });
  });

  it('does not warn about expiry when the offer is permanent', () => {
    const permanentEndingSoon = offer({ kind: 'permanent', endsAt: new Date(NOW.getTime() + 2 * HOUR) });
    const decision = evaluateFreeOfferAlert({
      offer: permanentEndingSoon,
      now: NOW,
      alreadyAlertedKeys: new Set([offerAlertKey(permanentEndingSoon, 'new-free-offer')]),
    });

    expect(decision.status).toBe('skip');
  });

  it('stays silent about a temporary offer that ends more than 24 hours from now', () => {
    const decision = evaluateFreeOfferAlert({
      offer: offer({ kind: 'temporary', endsAt: new Date(NOW.getTime() + 48 * HOUR) }),
      now: NOW,
      alreadyAlertedKeys: new Set([offerAlertKey(offer(), 'new-free-offer')]),
    });

    expect(decision).toMatchObject({ status: 'skip', reason: 'duplicate' });
  });

  it('does not alert for an offer whose end date has already passed', () => {
    const decision = evaluateFreeOfferAlert({
      offer: offer({ kind: 'temporary', endsAt: new Date(NOW.getTime() - HOUR) }),
      now: NOW,
      alreadyAlertedKeys: new Set(),
    });

    expect(decision).toMatchObject({ status: 'skip', reason: 'expired' });
  });

  it('does not alert for an offer that has not started yet', () => {
    const decision = evaluateFreeOfferAlert({
      offer: offer({ startsAt: new Date(NOW.getTime() + HOUR) }),
      now: NOW,
      alreadyAlertedKeys: new Set(),
    });

    expect(decision).toMatchObject({ status: 'skip', reason: 'not-started' });
  });
});

describe('offerAlertKey', () => {
  it('differs per reason so an expiry warning is not swallowed by the announcement', () => {
    expect(offerAlertKey(offer(), 'new-free-offer')).not.toBe(offerAlertKey(offer(), 'expiring-soon'));
  });

  it('stays silent about an offer the owner already owns', () => {
    const decision = evaluateFreeOfferAlert({
      offer: offer(),
      now: NOW,
      alreadyAlertedKeys: new Set(),
      isOwned: true,
    });

    expect(decision).toEqual({ status: 'skip', reason: 'already-owned', key: offerAlertKey(offer(), 'new-free-offer') });
  });
});
