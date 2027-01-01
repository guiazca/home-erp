import { describe, expect, it } from 'vitest';
import { gameAlertDrafts, type CatalogOffer, type GameMember } from './game-alert-drafts';

const NOW = new Date('2027-01-10T08:00:00Z');
const DAY = 86_400_000;

const offer = (over: Partial<CatalogOffer> = {}): CatalogOffer => ({
  key: 'epic:1',
  supplier: 'epic',
  supplierId: '1',
  title: 'Jogo Sintético',
  url: 'https://store.example/1',
  kind: 'permanent',
  currency: 'EUR',
  startsAt: null,
  endsAt: null,
  createdAt: new Date(NOW.getTime() - DAY),
  ...over,
});

const member = (over: Partial<GameMember> = {}): GameMember => ({
  userId: 'u-1',
  wishlistKeys: new Set(),
  ownedKeys: new Set(),
  ...over,
});

describe('gameAlertDrafts', () => {
  it('announces a new free game to each person, for that person only', () => {
    const drafts = gameAlertDrafts([offer()], [member({ userId: 'u-1' }), member({ userId: 'u-2' })], NOW);
    expect(drafts.map((d) => [d.kind, d.userId])).toEqual([
      ['GAME_FREE', 'u-1'],
      ['GAME_FREE', 'u-2'],
    ]);
  });

  it('a game on the person\u2019s wishlist is a wishlist alert, matched by title whatever its case and spaces', () => {
    const drafts = gameAlertDrafts([offer({ title: '  Jogo   SINTÉTICO ' })], [member({ wishlistKeys: new Set(['jogo sintético']) })], NOW);
    expect(drafts[0]?.kind).toBe('GAME_WISHLIST_FREE');
  });

  it('does not announce a game the person already claimed', () => {
    expect(gameAlertDrafts([offer()], [member({ ownedKeys: new Set(['epic:1']) })], NOW)).toEqual([]);
  });

  it('warns once that a temporary offer is ending, in the last day, with the end date in the key', () => {
    const endsAt = new Date(NOW.getTime() + 12 * 3_600_000);
    const [draft] = gameAlertDrafts([offer({ kind: 'temporary', endsAt })], [member()], NOW);
    expect(draft).toMatchObject({
      kind: 'GAME_ENDING',
      key: `game:u-1:epic:1:${endsAt.toISOString()}:ending`,
      params: { name: 'Jogo Sintético', date: endsAt.toISOString().slice(0, 10) },
    });
  });

  it('an offer with no end date is announced only in the first seven days after it appears', () => {
    expect(gameAlertDrafts([offer({ createdAt: new Date(NOW.getTime() - 7 * DAY) })], [member()], NOW)).toHaveLength(1);
    expect(gameAlertDrafts([offer({ createdAt: new Date(NOW.getTime() - 7 * DAY - 1) })], [member()], NOW)).toEqual([]);
  });

  it('a revoked member is not in the list, so no alert for them (the caller only passes active members)', () => {
    expect(gameAlertDrafts([offer()], [], NOW)).toEqual([]);
  });

  it('skips offers that have not started or have already ended', () => {
    expect(gameAlertDrafts([offer({ startsAt: new Date(NOW.getTime() + DAY) })], [member()], NOW)).toEqual([]);
    expect(gameAlertDrafts([offer({ kind: 'temporary', endsAt: new Date(NOW.getTime() - 1) })], [member()], NOW)).toEqual([]);
  });
});
