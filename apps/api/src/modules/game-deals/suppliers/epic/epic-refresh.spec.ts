import { describe, expect, it } from 'vitest';
import { createInMemoryFreeOfferStore } from '../../domain/free-offer-store';
import type { FreeOffer } from '../../domain/free-offer';
import { createEpicRefresher } from './epic-refresh';
import { syntheticEpicPayload } from './epic-free-games.fixtures';
import type { FetchJson } from './epic-free-games';

const NOW = new Date('2026-12-24T12:00:00Z');

function payloadFetcher(payload: unknown = syntheticEpicPayload()): FetchJson {
  return () => Promise.resolve(payload);
}

function failingFetcher(): FetchJson {
  return () => Promise.reject(new Error('timeout'));
}

function otherSupplierOffer(): FreeOffer {
  return {
    key: 'steam:999',
    supplier: 'steam',
    supplierId: '999',
    title: 'Other supplier',
    url: 'https://store.example.test/steam/999',
    kind: 'permanent',
    currency: 'EUR',
    startsAt: null,
    endsAt: null,
  };
}

describe('createEpicRefresher', () => {
  it('stores the current free Epic offers', async () => {
    const store = createInMemoryFreeOfferStore();
    const refresh = createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW });

    const result = await refresh();

    expect(result).toEqual({ status: 'ok', stored: 1 });
    const stored = await store.listActiveOffers();
    expect(stored.map((o) => o.key)).toEqual(['epic:synthetic-free-a']);
  });

  it('keeps the stored offers when Epic answers with an empty catalogue, and says there are no offers', async () => {
    const store = createInMemoryFreeOfferStore();
    await createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW })();

    const emptyCatalogue = { data: { Catalog: { searchStore: { elements: [] } } } };
    const result = await createEpicRefresher({
      fetchJson: payloadFetcher(emptyCatalogue),
      store,
      now: () => NOW,
    })();

    expect(result).toEqual({ status: 'unavailable', reason: 'no-offers' });
    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:synthetic-free-a']);
  });

  it('keeps the stored offers when the supplier is unavailable', async () => {
    const store = createInMemoryFreeOfferStore();
    await createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW })();

    const result = await createEpicRefresher({ fetchJson: failingFetcher(), store, now: () => NOW })();

    expect(result).toEqual({ status: 'unavailable', reason: 'network' });
    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:synthetic-free-a']);
  });

  it('keeps the stored offers when the payload has an unexpected shape', async () => {
    const store = createInMemoryFreeOfferStore();
    await createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW })();

    const result = await createEpicRefresher({
      fetchJson: payloadFetcher({ changed: true }),
      store,
      now: () => NOW,
    })();

    expect(result).toEqual({ status: 'unavailable', reason: 'invalid-payload' });
    expect(await store.listActiveOffers()).toHaveLength(1);
  });

  it('does not touch offers from other suppliers', async () => {
    const store = createInMemoryFreeOfferStore();
    await store.replaceActiveOffers('steam', [otherSupplierOffer()], NOW);

    await createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW })();

    const keys = (await store.listActiveOffers()).map((o) => o.key);
    expect(keys).toContain('steam:999');
    expect(keys).toContain('epic:synthetic-free-a');
  });

  it('skips a run that starts while another run is still in progress', async () => {
    const store = createInMemoryFreeOfferStore();
    let release: () => void = () => undefined;
    const slowFetcher: FetchJson = () =>
      new Promise((resolve) => {
        release = () => resolve(syntheticEpicPayload());
      });
    const refresh = createEpicRefresher({ fetchJson: slowFetcher, store, now: () => NOW });

    const first = refresh();
    const second = await refresh();
    release();
    const firstResult = await first;

    expect(second).toEqual({ status: 'skipped', reason: 'already-running' });
    expect(firstResult).toEqual({ status: 'ok', stored: 1 });
  });

  it('allows a new run after the previous one has finished', async () => {
    const store = createInMemoryFreeOfferStore();
    const refresh = createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW });

    await refresh();
    const again = await refresh();

    expect(again).toEqual({ status: 'ok', stored: 1 });
  });

  it('releases the lock even when the run fails', async () => {
    const store = createInMemoryFreeOfferStore();
    const refresh = createEpicRefresher({ fetchJson: failingFetcher(), store, now: () => NOW });

    await refresh();
    const again = await refresh();

    expect(again).toEqual({ status: 'unavailable', reason: 'network' });
  });

  it('releases the lock when the store throws during the run', async () => {
    const base = createInMemoryFreeOfferStore();
    let failNext = true;
    const store = {
      ...base,
      replaceActiveOffers: (...args: Parameters<typeof base.replaceActiveOffers>) => {
        if (failNext) {
          failNext = false;
          return Promise.reject(new Error('store unavailable'));
        }
        return base.replaceActiveOffers(...args);
      },
    };
    const refresh = createEpicRefresher({ fetchJson: payloadFetcher(), store, now: () => NOW });

    await expect(refresh()).rejects.toThrow('store unavailable');
    const again = await refresh();

    expect(again).toEqual({ status: 'ok', stored: 1 });
  });
});
