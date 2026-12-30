import { describe, expect, it } from 'vitest';
import { classifySupplierOffer, dedupeFreeOffers, type SupplierOffer } from './free-offer';
import { syntheticEpicOffers } from './free-offer.fixtures';

const NOW = new Date('2026-12-24T12:00:00Z');

function offer(overrides: Partial<SupplierOffer> = {}): SupplierOffer {
  return {
    supplier: 'epic',
    supplierId: 'synthetic-game-1',
    title: 'Synthetic Game',
    url: 'https://store.example.test/p/synthetic-game-1',
    originalPriceCents: 1999n,
    finalPriceCents: 0n,
    currency: 'EUR',
    startsAt: new Date('2026-12-17T16:00:00Z'),
    endsAt: new Date('2026-12-31T16:00:00Z'),
    entitlement: 'permanent',
    requiresSubscription: false,
    ...overrides,
  };
}

describe('classifySupplierOffer', () => {
  it('classifies a free game kept permanently as permanent', () => {
    const result = classifySupplierOffer(offer(), NOW);

    expect(result).toMatchObject({
      status: 'free',
      offer: { kind: 'permanent', key: 'epic:synthetic-game-1', endsAt: new Date('2026-12-31T16:00:00Z') },
    });
  });

  it('classifies a time-limited free access as temporary', () => {
    const result = classifySupplierOffer(offer({ entitlement: 'temporary' }), NOW);

    expect(result).toMatchObject({ status: 'free', offer: { kind: 'temporary' } });
  });

  it('classifies a trial or weekend as trial', () => {
    const result = classifySupplierOffer(offer({ entitlement: 'trial' }), NOW);

    expect(result).toMatchObject({ status: 'free', offer: { kind: 'trial' } });
  });

  it('keeps null dates when the supplier does not publish them', () => {
    const result = classifySupplierOffer(offer({ startsAt: null, endsAt: null }), NOW);

    expect(result).toMatchObject({ status: 'free', offer: { startsAt: null, endsAt: null } });
  });

  it('rejects an offer that still has a price', () => {
    const result = classifySupplierOffer(offer({ finalPriceCents: 999n }), NOW);

    expect(result).toEqual({ status: 'rejected', reason: 'not-free' });
  });

  it('rejects an offer that has not started yet, even with a future end date', () => {
    const result = classifySupplierOffer(offer({ startsAt: new Date('2026-12-30T16:00:00Z') }), NOW);

    expect(result).toEqual({ status: 'rejected', reason: 'not-started' });
  });

  it('rejects a title longer than the stored column allows', () => {
    const result = classifySupplierOffer(offer({ title: 'x'.repeat(301) }), NOW);

    expect(result).toEqual({ status: 'rejected', reason: 'invalid-text' });
  });

  it('rejects a url that is not https or is longer than the stored column allows', () => {
    expect(classifySupplierOffer(offer({ url: 'http://store.example.test/p/1' }), NOW)).toEqual({
      status: 'rejected',
      reason: 'invalid-text',
    });
    expect(classifySupplierOffer(offer({ url: `https://store.example.test/${'a'.repeat(1000)}` }), NOW)).toEqual({
      status: 'rejected',
      reason: 'invalid-text',
    });
  });

  it('accepts a url exactly as long as the stored column, and an offer that starts exactly now', () => {
    const url = 'https://store.example.test/'.padEnd(1000, 'a');
    expect(classifySupplierOffer(offer({ url, startsAt: NOW }), NOW)).toMatchObject({ status: 'free', offer: { url } });
    expect(classifySupplierOffer(offer({ url: `${url}a` }), NOW)).toEqual({ status: 'rejected', reason: 'invalid-text' });
  });

  it.each([{ title: 'Jogo\0' }, { supplierId: 'jogo\0' }])('rejects a null character, which the database refuses: %j', (over) => {
    expect(classifySupplierOffer(offer(over), NOW)).toEqual({ status: 'rejected', reason: 'invalid-text' });
  });

  it('rejects an offer whose end date has passed', () => {
    const result = classifySupplierOffer(offer({ endsAt: new Date('2026-12-23T16:00:00Z') }), NOW);

    expect(result).toEqual({ status: 'rejected', reason: 'expired' });
  });

  it('rejects an offer that ends exactly now as expired', () => {
    const result = classifySupplierOffer(offer({ endsAt: NOW }), NOW);

    expect(result).toEqual({ status: 'rejected', reason: 'expired' });
  });

  it('rejects an offer that ends before it starts as invalid dates', () => {
    const result = classifySupplierOffer(
      offer({ startsAt: new Date('2026-12-30T00:00:00Z'), endsAt: new Date('2026-12-29T00:00:00Z') }),
      NOW,
    );

    expect(result).toEqual({ status: 'rejected', reason: 'invalid-dates' });
  });

  it('rejects a free offer that needs a subscription', () => {
    const result = classifySupplierOffer(offer({ requiresSubscription: true }), NOW);

    expect(result).toEqual({ status: 'rejected', reason: 'subscription-only' });
  });

  it('builds the key from supplier and supplier id so the same game from two suppliers differs', () => {
    const epic = classifySupplierOffer(offer({ supplier: 'epic', supplierId: 'x' }), NOW);
    const other = classifySupplierOffer(offer({ supplier: 'steam', supplierId: 'x' }), NOW);

    expect(epic.status === 'free' && other.status === 'free' && epic.offer.key !== other.offer.key).toBe(true);
  });
});

describe('dedupeFreeOffers', () => {
  it('keeps one entry per supplier and supplier id, preferring the first seen', () => {
    const first = classifySupplierOffer(offer({ title: 'First' }), NOW);
    const duplicate = classifySupplierOffer(offer({ title: 'Duplicate' }), NOW);
    if (first.status !== 'free' || duplicate.status !== 'free') throw new Error('fixture must be free');

    const result = dedupeFreeOffers([first.offer, duplicate.offer]);

    expect(result).toHaveLength(1);
    expect(result[0]?.title).toBe('First');
  });

  it('keeps offers with different supplier ids', () => {
    const a = classifySupplierOffer(offer({ supplierId: 'a' }), NOW);
    const b = classifySupplierOffer(offer({ supplierId: 'b' }), NOW);
    if (a.status !== 'free' || b.status !== 'free') throw new Error('fixture must be free');

    expect(dedupeFreeOffers([a.offer, b.offer])).toHaveLength(2);
  });
});

describe('synthetic Epic fixtures', () => {
  it('classifies the fixture set into the expected statuses', () => {
    const results = syntheticEpicOffers.map((item) => classifySupplierOffer(item.offer, NOW));

    expect(results.map((r) => (r.status === 'free' ? r.offer.kind : r.reason))).toEqual(syntheticEpicOffers.map((item) => item.expected));
  });
});

describe('classifySupplierOffer and offers that are not promotions', () => {
  const base = {
    supplier: 'epic',
    supplierId: 'id-1',
    title: 'Jogo',
    url: 'https://store.epicgames.com/p/jogo',
    originalPriceCents: 1999n,
    finalPriceCents: 0n,
    currency: 'EUR',
    startsAt: null,
    endsAt: null,
    entitlement: 'permanent' as const,
    requiresSubscription: false,
  };
  const at = new Date('2026-12-30T00:00:00Z');

  it('refuses something that never had a price', () => {
    expect(classifySupplierOffer({ ...base, originalPriceCents: 0n }, at)).toEqual({ status: 'rejected', reason: 'never-paid' });
  });

  it('keeps the currency of the store', () => {
    expect(classifySupplierOffer({ ...base, currency: 'USD' }, at)).toMatchObject({ status: 'free', offer: { currency: 'USD' } });
  });

  it.each(['', 'EURO', 'eur', 'E\0R'])('refuses a currency the catalogue cannot store (%j)', (currency) => {
    expect(classifySupplierOffer({ ...base, currency }, at)).toEqual({ status: 'rejected', reason: 'invalid-text' });
  });

  it('refuses an identifier the catalogue cannot store', () => {
    expect(classifySupplierOffer({ ...base, supplierId: 'x'.repeat(191) }, at)).toEqual({ status: 'rejected', reason: 'invalid-text' });
  });
});
