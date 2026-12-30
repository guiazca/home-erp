import type { FreeOfferStore } from '../../domain/free-offer-store';
import { fetchEpicFreeGames, type FetchJson } from './epic-free-games';

export interface EpicRefresherDeps {
  fetchJson: FetchJson;
  store: FreeOfferStore;
  now: () => Date;
}

export type EpicRefreshResult =
  | { status: 'ok'; stored: number }
  | { status: 'unavailable'; reason: 'network' | 'invalid-payload' | 'no-offers' }
  | { status: 'skipped'; reason: 'already-running' };

export const EPIC_SUPPLIER = 'epic';

/**
 * Periodic refresh of the Epic free-offer catalogue.
 *
 * Rules:
 * - A failed, malformed or empty fetch never changes the stored catalogue. A temporary
 *   outage, or a schema change that drops every element, would otherwise look like
 *   "no free games" and deactivate everything. An empty result is reported as
 *   'no-offers' and changes nothing. Offers that are really over are shown as expired: consumers check the end date.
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
      if (fetched.offers.length === 0) {
        return { status: 'unavailable', reason: 'no-offers' };
      }
      await deps.store.replaceActiveOffers(EPIC_SUPPLIER, fetched.offers, now);
      return { status: 'ok', stored: fetched.offers.length };
    } finally {
      running = false;
    }
  };
}
