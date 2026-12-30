import { describe, expect, it } from 'vitest';
import { parseFeed } from './catalog';
import { mergeOffers, nextToClaim, type GameRecord } from './plan';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-30T12:00:00Z');

const element = (id: string, over: object = {}) => ({
  id,
  title: `Synthetic ${id}`,
  offerMappings: [{ pageType: 'productHome', pageSlug: `synthetic-${id}` }],
  price: { totalPrice: { discountPrice: 0, originalPrice: 1999 } },
  promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-24T16:00:00Z', endDate: '2026-12-31T16:00:00Z' }] }] },
  ...over,
});
const feed = (...elements: object[]) => ({ data: { Catalog: { searchStore: { elements } } } });
const game = (key: string, over: Partial<GameRecord> = {}): GameRecord => ({
  key,
  title: key,
  url: `https://store.epicgames.com/en-US/p/${key}`,
  endsAt: NOW + 72 * HOUR,
  outcome: null,
  attemptedAt: null,
  inErp: false,
  ...over,
});

const offer = (key: string) => ({ key, title: key, url: 'https://store.epicgames.com/en-US/p/x', endsAt: NOW + HOUR });

describe('parseFeed', () => {
  it('keeps only games that are free now and normally paid', () => {
    const offers = parseFeed(
      feed(
        element('a'),
        element('paid', { price: { totalPrice: { discountPrice: 499, originalPrice: 1999 } } }),
        element('always-free', { price: { totalPrice: { discountPrice: 0, originalPrice: 0 } } }),
        element('upcoming', { promotions: { promotionalOffers: [] } }),
        element('odd-slug', { offerMappings: [{ pageType: 'productHome', pageSlug: '../../id/login' }] }),
      ),
      NOW,
    );
    expect(offers).toEqual([
      {
        key: 'epic:a',
        title: 'Synthetic a',
        url: 'https://store.epicgames.com/en-US/p/synthetic-a',
        endsAt: Date.parse('2026-12-31T16:00:00Z'),
      },
    ]);
  });

  it('refuses an answer that is not the list, instead of reading it as no games', () => {
    expect(() => parseFeed({ errors: [] }, NOW)).toThrow();
  });
});

describe('nextToClaim', () => {
  it('takes the game that ends first and never one already settled', () => {
    const games = [
      game('late'),
      game('soon', { endsAt: NOW + HOUR }),
      game('owned', { endsAt: NOW + 1, outcome: 'owned' }),
      game('over', { endsAt: NOW }),
    ];
    expect(nextToClaim(games, NOW)?.key).toBe('soon');
    expect(nextToClaim([game('x', { outcome: 'claimed' }), game('y', { outcome: 'unavailable' })], NOW, true)).toBeNull();
  });

  it('waits before trying again, less on the last day, and not at all when asked by hand', () => {
    const failed = { outcome: 'failed', attemptedAt: NOW - 4 * HOUR } as const;
    expect(nextToClaim([game('a', failed)], NOW)).toBeNull();
    expect(nextToClaim([game('a', { ...failed, endsAt: NOW + 5 * HOUR })], NOW)?.key).toBe('a');
    expect(nextToClaim([game('a', failed)], NOW, true)?.key).toBe('a');
  });
});

describe('mergeOffers', () => {
  it('keeps what happened to a game, and forgets old ones', () => {
    const claimed = game('a', { outcome: 'claimed', inErp: true });
    const merged = mergeOffers([claimed, game('old', { endsAt: NOW - 31 * 24 * HOUR })], [offer('a'), offer('b')], NOW);
    expect(merged.map((item) => [item.key, item.outcome, item.inErp])).toEqual([
      ['a', 'claimed', true],
      ['b', null, false],
    ]);
  });
});
