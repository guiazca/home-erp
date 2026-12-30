import { describe, expect, it } from 'vitest';
import type { FreeOffer } from './free-offer';
import { planClaims } from './claim-plan';

const NOW = new Date('2026-12-26T12:00:00Z');

function offer(overrides: Partial<FreeOffer> = {}): FreeOffer {
  return {
    key: 'epic:synthetic-game-1',
    supplier: 'epic',
    supplierId: 'synthetic-game-1',
    title: 'Synthetic Game',
    url: 'https://store.example.test/p/synthetic-game-1',
    kind: 'permanent',
    currency: 'EUR',
    startsAt: null,
    endsAt: new Date('2026-12-31T16:00:00Z'),
    ...overrides,
  };
}

describe('planClaims', () => {
  it('lists every free offer and marks it claimable when nothing blocks it', () => {
    const items = planClaims([offer()], { ownedKeys: new Set(), now: NOW });

    expect(items).toEqual([{ offer: offer(), eligibility: { status: 'eligible' } }]);
  });

  it('keeps an offer already owned in the list but blocks its claim', () => {
    const items = planClaims([offer()], { ownedKeys: new Set(['epic:synthetic-game-1']), now: NOW });

    expect(items).toEqual([{ offer: offer(), eligibility: { status: 'blocked', reason: 'already-owned' } }]);
  });

  it('blocks an expired offer that is still in the catalog', () => {
    const items = planClaims([offer({ endsAt: new Date('2026-12-25T00:00:00Z') })], { ownedKeys: new Set(), now: NOW });

    expect(items.map((i) => i.eligibility)).toEqual([{ status: 'blocked', reason: 'expired' }]);
  });

  it('uses the currency the store gave, instead of assuming euros', () => {
    const items = planClaims([offer({ currency: 'USD' })], { ownedKeys: new Set(), now: NOW });

    expect(items.map((i) => i.eligibility)).toEqual([{ status: 'blocked', reason: 'unsupported-currency' }]);
  });

  it('keeps the input order and handles an empty catalog', () => {
    expect(planClaims([], { ownedKeys: new Set(), now: NOW })).toEqual([]);

    const items = planClaims([offer({ key: 'epic:a', supplierId: 'a' }), offer({ key: 'epic:b', supplierId: 'b' })], {
      ownedKeys: new Set(['epic:b']),
      now: NOW,
    });

    expect(items.map((i) => i.offer.key)).toEqual(['epic:a', 'epic:b']);
    expect(items.map((i) => i.eligibility.status)).toEqual(['eligible', 'blocked']);
  });
});
