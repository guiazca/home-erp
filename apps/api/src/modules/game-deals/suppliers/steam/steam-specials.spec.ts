import { describe, expect, it } from 'vitest';
import { createSteamRefresher } from './steam-refresh';
import { createInMemoryFreeOfferStore } from '../../domain/free-offer-store';
import { fetchSteamFreeGames, STEAM_FEATURED_URL, type FetchJson } from './steam-specials';

// Synthetic items shaped like Steam's front-page answer. No real game data.
const NOW = new Date('2026-12-30T12:00:00Z');
const ENDS = Math.floor(new Date('2027-01-05T12:00:00Z').getTime() / 1000);

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: 900001,
    name: 'Synthetic Game',
    currency: 'EUR',
    original_price: 1999,
    final_price: 0,
    discount_percent: 100,
    discount_expiration: ENDS,
    ...overrides,
  };
}

const payloadOf = (items: unknown[]) => ({ specials: { id: 'specials', name: 'Specials', items } });
const fetcher =
  (payload: unknown): FetchJson =>
  () =>
    Promise.resolve(payload);

describe('fetchSteamFreeGames', () => {
  it('keeps an item on sale at zero, with the end of its discount', async () => {
    const result = await fetchSteamFreeGames(fetcher(payloadOf([item()])), NOW);

    expect(result).toEqual({
      status: 'ok',
      offers: [
        {
          key: 'steam:900001',
          supplier: 'steam',
          supplierId: '900001',
          title: 'Synthetic Game',
          url: 'https://store.steampowered.com/app/900001',
          kind: 'permanent',
          currency: 'EUR',
          startsAt: null,
          endsAt: new Date(ENDS * 1000),
        },
      ],
      confirmedEmpty: false,
    });
  });

  it('refuses an item that still costs money', async () => {
    const result = await fetchSteamFreeGames(fetcher(payloadOf([item({ final_price: 499, discount_percent: 75 })])), NOW);
    expect(result).toEqual({ status: 'ok', offers: [], confirmedEmpty: true });
  });

  it('refuses a free game that never had a price', async () => {
    const result = await fetchSteamFreeGames(fetcher(payloadOf([item({ original_price: 0 })])), NOW);
    expect(result).toEqual({ status: 'ok', offers: [], confirmedEmpty: true });
  });

  it('refuses an item whose discount has already ended', async () => {
    const past = Math.floor(new Date('2026-12-29T12:00:00Z').getTime() / 1000);
    const result = await fetchSteamFreeGames(fetcher(payloadOf([item({ discount_expiration: past })])), NOW);
    expect(result).toEqual({ status: 'ok', offers: [], confirmedEmpty: true });
  });

  it('keeps the offer without an end date when Steam gives none', async () => {
    const result = await fetchSteamFreeGames(fetcher(payloadOf([item({ discount_expiration: 0 })])), NOW);
    expect(result.status === 'ok' && result.offers[0]?.endsAt).toBeNull();
  });

  it('treats an end date no date can hold as unknown', async () => {
    const result = await fetchSteamFreeGames(fetcher(payloadOf([item({ discount_expiration: 1e15 })])), NOW);
    expect(result.status === 'ok' && result.offers[0]?.endsAt).toBeNull();
  });

  it('leaves out packages and bundles, whose ids are not game ids', async () => {
    const result = await fetchSteamFreeGames(
      fetcher(payloadOf([item({ type: 1 }), item({ type: 2 }), item({ id: 900002, type: 0 })])),
      NOW,
    );
    expect(result.status === 'ok' && result.offers.map((o) => o.supplierId)).toEqual(['900002']);
  });

  it('skips a malformed item and keeps the rest', async () => {
    const result = await fetchSteamFreeGames(
      fetcher(payloadOf([item({ id: 'x' }), item({ name: 42 }), item({ final_price: 0.5 }), item({ id: 900002, name: 'Second' })])),
      NOW,
    );
    expect(result.status === 'ok' && result.offers.map((o) => o.supplierId)).toEqual(['900002']);
  });

  it('reports a changed answer as an invalid payload', async () => {
    expect(await fetchSteamFreeGames(fetcher({ specials: {} }), NOW)).toEqual({ status: 'unavailable', reason: 'invalid-payload' });
    expect(await fetchSteamFreeGames(fetcher([]), NOW)).toEqual({ status: 'unavailable', reason: 'invalid-payload' });
  });

  it('reports a failed request as a network problem', async () => {
    const failing: FetchJson = () => Promise.reject(new Error('store answered 503'));
    expect(await fetchSteamFreeGames(failing, NOW)).toEqual({ status: 'unavailable', reason: 'network' });
  });

  it('asks Steam for the Portuguese store in euros', () => {
    expect(STEAM_FEATURED_URL).toContain('cc=pt');
  });
});

describe('createSteamRefresher', () => {
  it('stores the Steam offers and leaves the catalogue unchanged when the read is empty', async () => {
    const store = createInMemoryFreeOfferStore();
    const refresh = createSteamRefresher({ fetchJson: fetcher(payloadOf([item()])), store, now: () => NOW });
    expect(await refresh()).toEqual({ status: 'ok', stored: 1 });
    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['steam:900001']);

    const empty = createSteamRefresher({ fetchJson: fetcher(payloadOf([])), store, now: () => NOW });
    expect(await empty()).toEqual({ status: 'unavailable', reason: 'no-offers' });
    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['steam:900001']);
  });

  it('takes an offer without an end date off the list once Steam lists games and none is free', async () => {
    const store = createInMemoryFreeOfferStore();
    const read = (items: unknown[]) => createSteamRefresher({ fetchJson: fetcher(payloadOf(items)), store, now: () => NOW })();
    await read([item({ discount_expiration: 0 })]);

    // Nothing understood: the answer may have changed shape, so the list stays.
    expect(await read([{ id: 'x' }])).toEqual({ status: 'unavailable', reason: 'no-offers' });
    expect(await store.listActiveOffers()).toHaveLength(1);

    expect(await read([item({ final_price: 499, discount_percent: 75 })])).toEqual({ status: 'unavailable', reason: 'no-offers' });
    expect(await store.listActiveOffers()).toEqual([]);
  });
});
