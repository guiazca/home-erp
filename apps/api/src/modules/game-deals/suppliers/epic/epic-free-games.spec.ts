import { describe, expect, it } from 'vitest';
import { fetchEpicFreeGames, type FetchJson } from './epic-free-games';
import { syntheticEpicPayload } from './epic-free-games.fixtures';

const NOW = new Date('2026-12-24T12:00:00Z');

function fetcherReturning(payload: unknown): FetchJson {
  return () => Promise.resolve(payload);
}

describe('fetchEpicFreeGames', () => {
  it('maps a current free game to a permanent free offer with its window', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning(syntheticEpicPayload()), NOW);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.offers).toContainEqual(
      expect.objectContaining({
        key: 'epic:synthetic-free-a',
        title: 'Synthetic Free A',
        url: 'https://store.epicgames.com/p/synthetic-game-a',
        kind: 'permanent',
        currency: 'EUR',
        startsAt: new Date('2026-12-17T16:00:00Z'),
        endsAt: new Date('2026-12-31T16:00:00Z'),
      }),
    );
  });

  it('skips a game that only has an upcoming promotion', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning(syntheticEpicPayload()), NOW);

    if (result.status !== 'ok') throw new Error('expected ok');
    expect(result.offers.map((o) => o.supplierId)).not.toContain('synthetic-upcoming-b');
  });

  it('skips a current promotion that still has a price', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning(syntheticEpicPayload()), NOW);

    if (result.status !== 'ok') throw new Error('expected ok');
    expect(result.offers.map((o) => o.supplierId)).not.toContain('synthetic-paid-c');
  });

  it('skips a promotion whose end date has passed', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning(syntheticEpicPayload()), NOW);

    if (result.status !== 'ok') throw new Error('expected ok');
    expect(result.offers.map((o) => o.supplierId)).not.toContain('synthetic-expired-d');
  });

  it('keeps the other offers when one element is malformed', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning(syntheticEpicPayload()), NOW);

    if (result.status !== 'ok') throw new Error('expected ok');
    expect(result.offers.map((o) => o.supplierId)).toContain('synthetic-free-a');
  });

  it('deduplicates an element that appears twice in the catalog', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning(syntheticEpicPayload()), NOW);

    if (result.status !== 'ok') throw new Error('expected ok');
    const ids = result.offers.map((o) => o.key);
    expect(ids.filter((k) => k === 'epic:synthetic-free-a')).toHaveLength(1);
  });

  it('reports unavailable when the supplier cannot be reached', async () => {
    const failing: FetchJson = () => Promise.reject(new Error('socket hang up'));

    const result = await fetchEpicFreeGames(failing, NOW);

    expect(result).toEqual({ status: 'unavailable', reason: 'network' });
  });

  it('reports invalid-payload when the top-level shape is unexpected', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning({ unexpected: true }), NOW);

    expect(result).toEqual({ status: 'unavailable', reason: 'invalid-payload' });
  });

  it('returns an empty list when the catalog has no elements', async () => {
    const result = await fetchEpicFreeGames(fetcherReturning({ data: { Catalog: { searchStore: { elements: [] } } } }), NOW);

    expect(result).toEqual({ status: 'ok', offers: [] });
  });

  describe('store page', () => {
    const urlOf = async (over: Record<string, unknown>) => {
      const payload = syntheticEpicPayload() as { data: { Catalog: { searchStore: { elements: Record<string, unknown>[] } } } };
      const { searchStore } = payload.data.Catalog;
      searchStore.elements = [{ ...searchStore.elements[0], ...over }];
      const result = await fetchEpicFreeGames(() => Promise.resolve(payload), new Date('2026-12-24T12:00:00Z'));
      return result.status === 'ok' ? result.offers.map((offer) => offer.url) : result.reason;
    };

    it.each([
      [
        'the page of the offer',
        { productSlug: null, offerMappings: [{ pageSlug: 'offer-a1b2', pageType: 'productHome' }] },
        'p/offer-a1b2',
      ],
      [
        'the page of the game',
        { productSlug: '', offerMappings: [], catalogNs: { mappings: [{ pageSlug: 'game-c3', pageType: 'productHome' }] } },
        'p/game-c3',
      ],
      ['the slug without its home suffix', { productSlug: 'synthetic-game-a/home' }, 'p/synthetic-game-a'],
      ['the page of a bundle', { categories: [{ path: 'bundles' }], productSlug: 'synthetic-pack' }, 'bundles/synthetic-pack'],
      ['the free games page when no slug is usable', { productSlug: '[]', catalogNs: { mappings: null } }, 'free-games'],
      ['the free games page for a slug that leaves the path', { productSlug: '../../x' }, 'free-games'],
    ])('links to %s', async (_case, over, path) => {
      expect(await urlOf(over)).toEqual([`https://store.epicgames.com/${path}`]);
    });
  });
});
