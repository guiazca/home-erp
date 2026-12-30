import type { FreeOffer } from '../domain/free-offer';
import type { FreeOfferStore } from '../domain/free-offer-store';

/** Outcome of one read of a store, before anything is written. */
export type SupplierReadResult =
  /** `confirmedEmpty`: the store listed products that were understood, and none of them is free now. */
  { status: 'ok'; offers: FreeOffer[]; confirmedEmpty?: boolean } | { status: 'unavailable'; reason: 'network' | 'invalid-payload' };

export type SupplierRefreshResult =
  | { status: 'ok'; stored: number }
  | { status: 'unavailable'; reason: 'network' | 'invalid-payload' | 'no-offers' }
  | { status: 'skipped'; reason: 'already-running' };

export interface SupplierRefresherDeps {
  supplier: string;
  read: (now: Date) => Promise<SupplierReadResult>;
  store: FreeOfferStore;
  now: () => Date;
}

/**
 * Periodic refresh of one store's free-offer catalogue. The rules are shared by every supplier:
 *
 * - A failed, malformed or empty read never changes the stored catalogue. A temporary outage, or a
 *   schema change that drops every element, would otherwise look like "no free games" and deactivate
 *   everything. An empty result is reported as 'no-offers' and changes nothing, unless the adapter
 *   confirms it: then the old offers leave the list, because one without an end date never expires.
 *   Other offers that are really over are shown as expired: consumers check the end date.
 * - Only a successful read replaces the offers of this supplier; other suppliers are untouched.
 * - A run that starts while another is in progress is skipped, so two schedulers cannot write the
 *   catalogue at the same time. The lock is released even on failure.
 *
 * Scheduling (interval, retries with backoff) is outside this function on purpose.
 */
export function createSupplierRefresher(deps: SupplierRefresherDeps): () => Promise<SupplierRefreshResult> {
  let running = false;

  return async () => {
    if (running) {
      return { status: 'skipped', reason: 'already-running' };
    }
    running = true;
    try {
      const now = deps.now();
      const read = await deps.read(now);
      if (read.status === 'unavailable') {
        return { status: 'unavailable', reason: read.reason };
      }
      if (read.offers.length === 0) {
        if (read.confirmedEmpty) await deps.store.replaceActiveOffers(deps.supplier, [], now);
        return { status: 'unavailable', reason: 'no-offers' };
      }
      await deps.store.replaceActiveOffers(deps.supplier, read.offers, now);
      return { status: 'ok', stored: read.offers.length };
    } finally {
      running = false;
    }
  };
}
