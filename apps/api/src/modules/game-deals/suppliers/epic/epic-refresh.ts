import type { FreeOfferStore } from '../../domain/free-offer-store';
import { fetchEpicFreeGames, type FetchJson } from './epic-free-games';

export interface EpicRefresherDeps {
  fetchJson: FetchJson;
  store: FreeOfferStore;
  now: () => Date;
}

export type EpicRefreshResult =
  | { status: 'ok'; stored: number }
  | { status: 'unavailable'; reason: 'network' | 'invalid-payload' }
  | { status: 'skipped'; reason: 'already-running' };

const SUPPLIER = 'epic';

/**
 * Periodic refresh of the Epic free-offer catalogue.
 *
 * Rules:
 * - A failed or malformed fetch never changes the stored catalogue. Otherwise a
 *   temporary outage would look like "no free games" and deactivate everything.
 * - Only a successful fetch replaces the Epic offers; other suppliers are untouched.
 * - A run that starts while another is in progress is skipped, so two schedulers
 *   cannot write the catalogue at the same time. The lock is released even on failure.
 *
 * Scheduling (interval, retries with backoff) is outside this function on purpose,
 * so the rules above can be tested without timers.
 */
export function createEpicRefresher(deps: EpicRefresherDeps): () => Promise<EpicRefreshResult> {
  let running = false;

  return async () => {
    if (running) {
      return { status: 'skipped', reason: 'already-running' };
    }
    running = true;
    try {
      const now = deps.now();
      const fetched = await fetchEpicFreeGames(deps.fetchJson, now);
      if (fetched.status === 'unavailable') {
        return { status: 'unavailable', reason: fetched.reason };
      }
      await deps.store.replaceActiveOffers(SUPPLIER, fetched.offers, now);
      return { status: 'ok', stored: fetched.offers.length };
    } finally {
      running = false;
    }
  };
}
