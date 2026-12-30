import type { FreeOfferStore } from '../../domain/free-offer-store';
import { createSupplierRefresher, type SupplierRefreshResult } from '../refresh-supplier';
import { fetchSteamFreeGames, type FetchJson } from './steam-specials';

export const STEAM_SUPPLIER = 'steam';

export interface SteamRefresherDeps {
  fetchJson: FetchJson;
  store: FreeOfferStore;
  now: () => Date;
}

/** Steam's catalogue refresh. The rules are in `createSupplierRefresher`, shared with every store. */
export function createSteamRefresher(deps: SteamRefresherDeps): () => Promise<SupplierRefreshResult> {
  return createSupplierRefresher({
    supplier: STEAM_SUPPLIER,
    read: (now) => fetchSteamFreeGames(deps.fetchJson, now),
    store: deps.store,
    now: deps.now,
  });
}
