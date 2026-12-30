import { describe, expect, it } from 'vitest';
import { createInMemoryFreeOfferStore } from '../domain/free-offer-store';
import type { FreeOffer } from '../domain/free-offer';
import { listFreeOffers } from './list-free-offers';

const none = () => Promise.resolve(new Set<string>());
const NOW = new Date('2026-12-27T12:00:00Z');

const offer = (id: string, overrides: Partial<FreeOffer> = {}): FreeOffer => ({
  key: `epic:${id}`,
  supplier: 'epic',
  supplierId: id,
  title: `Synthetic ${id}`,
  url: `https://store.example.test/p/${id}`,
  kind: 'permanent',
  currency: 'EUR',
  startsAt: null,
  endsAt: new Date('2027-01-05T16:00:00Z'),
  ...overrides,
});

describe('listFreeOffers', () => {
  it('returns an empty list when the catalogue has no active offers', async () => {
    const store = createInMemoryFreeOfferStore();

    await expect(listFreeOffers({ store, now: () => NOW, ownedKeys: none })).resolves.toEqual([]);
  });

  it('lists each active offer with its eligibility, in catalogue order', async () => {
    const store = createInMemoryFreeOfferStore();
    await store.replaceActiveOffers('epic', [offer('a'), offer('b')], NOW);

    const items = await listFreeOffers({ store, now: () => NOW, ownedKeys: none });

    expect(items.map((i) => [i.key, i.eligibility.status])).toEqual([
      ['epic:a', 'eligible'],
      ['epic:b', 'eligible'],
    ]);
  });

  it('shows an expired offer with the reason instead of hiding it', async () => {
    const store = createInMemoryFreeOfferStore();
    await store.replaceActiveOffers('epic', [offer('old', { endsAt: new Date('2026-12-26T00:00:00Z') })], NOW);

    const [item] = await listFreeOffers({ store, now: () => NOW, ownedKeys: none });

    expect(item?.eligibility).toEqual({ status: 'blocked', reason: 'expired' });
  });

  it('says when the store gave the offer in another currency', async () => {
    const store = createInMemoryFreeOfferStore();
    await store.replaceActiveOffers('epic', [offer('usd', { currency: 'USD' })], NOW);

    const [item] = await listFreeOffers({ store, now: () => NOW, ownedKeys: none });

    expect(item?.eligibility).toEqual({ status: 'blocked', reason: 'unsupported-currency' });
  });

  it('returns the public fields only, with dates as ISO strings', async () => {
    const store = createInMemoryFreeOfferStore();
    await store.replaceActiveOffers('epic', [offer('a', { kind: 'trial' })], NOW);

    const [item] = await listFreeOffers({ store, now: () => NOW, ownedKeys: none });

    expect(item).toEqual({
      key: 'epic:a',
      supplier: 'epic',
      supplierId: 'a',
      title: 'Synthetic a',
      url: 'https://store.example.test/p/a',
      kind: 'trial',
      startsAt: null,
      endsAt: '2027-01-05T16:00:00.000Z',
      eligibility: { status: 'eligible' },
    });
  });

  it('shows an offer the person already has as owned', async () => {
    const store = createInMemoryFreeOfferStore();
    await store.replaceActiveOffers('epic', [offer('a'), offer('b')], NOW);

    const items = await listFreeOffers({ store, now: () => NOW, ownedKeys: () => Promise.resolve(new Set(['epic:b'])) });

    expect(items.map((i) => i.eligibility)).toEqual([{ status: 'eligible' }, { status: 'blocked', reason: 'already-owned' }]);
  });
});
