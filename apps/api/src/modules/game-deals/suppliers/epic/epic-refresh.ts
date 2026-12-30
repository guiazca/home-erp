import type { FreeOfferStore } from '../../domain/free-offer-store';
import { createSupplierRefresher, type SupplierRefreshResult } from '../refresh-supplier';
import { fetchEpicFreeGames, type FetchJson } from './epic-free-games';

export interface EpicRefresherDeps {
  fetchJson: FetchJson;
  store: FreeOfferStore;
  now: () => Date;
}

export type EpicRefreshResult = SupplierRefreshResult;

export const EPIC_SUPPLIER = 'epic';

/** Epic's catalogue refresh. The rules are in `createSupplierRefresher`, shared with every store. */
export function createEpicRefresher(deps: EpicRefresherDeps): () => Promise<EpicRefreshResult> {
  return createSupplierRefresher({
    supplier: EPIC_SUPPLIER,
    read: (now) => fetchEpicFreeGames(deps.fetchJson, now),
    store: deps.store,
    now: deps.now,
  });
}
