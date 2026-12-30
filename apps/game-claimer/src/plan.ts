import type { Offer } from './catalog';

/**
 * What the claim of one game ended in. Only `claimed`, `owned` and `unavailable` are final; the
 * others are tried again. `needs-you` is a check only a person can pass (captcha, age, Cloudflare).
 */
export type Outcome = 'claimed' | 'owned' | 'unavailable' | 'needs-you' | 'signed-out' | 'not-free' | 'failed';

export interface GameRecord extends Offer {
  outcome: Outcome | null;
  attemptedAt: number | null;
  /** The Home ERP already shows this game as owned. */
  inErp: boolean;
}

const HOUR = 3_600_000;
const FINAL: ReadonlySet<Outcome | null> = new Set<Outcome | null>(['claimed', 'owned', 'unavailable']);

export const isOwned = (game: GameRecord): boolean => game.outcome === 'claimed' || game.outcome === 'owned';

/** Keeps what is known of each game and forgets the ones that ended long ago. */
export function mergeOffers(games: readonly GameRecord[], offers: readonly Offer[], now: number): GameRecord[] {
  const known = new Map(games.map((game) => [game.key, game]));
  const listed = new Set(offers.map((offer) => offer.key));
  const current = offers.map((offer) => ({
    ...(known.get(offer.key) ?? { outcome: null, attemptedAt: null, inErp: false }),
    ...offer,
  }));
  const past = games.filter((game) => !listed.has(game.key) && game.endsAt > now - 30 * 24 * HOUR);
  return [...current, ...past];
}

/** A failed game is tried twice a day, and every three hours on its last day, when there is no tomorrow. */
export function nextToClaim(games: readonly GameRecord[], now: number, isManual = false): GameRecord | null {
  const due = games.filter((game) => {
    if (game.endsAt <= now || FINAL.has(game.outcome)) return false;
    if (game.attemptedAt === null || isManual) return true;
    const wait = game.endsAt - now < 24 * HOUR ? 3 * HOUR : 12 * HOUR;
    return now - game.attemptedAt >= wait;
  });
  return due.sort((a, b) => a.endsAt - b.endsAt)[0] ?? null;
}
