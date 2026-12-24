import type { FreeOffer } from './free-offer';

/**
 * Port for the public catalogue of free offers. Offers are public store data,
 * so this catalogue has no household. Private data (wishlists, notifications)
 * will be separate tables with household_id and their own isolation tests.
 */
export interface FreeOfferStore {
  /**
   * Makes `offers` the active set for `supplier`. Offers from that supplier that are
   * not in `offers` become inactive. Offers from other suppliers are not touched.
   */
  replaceActiveOffers(supplier: string, offers: readonly FreeOffer[], seenAt: Date): Promise<void>;
  listActiveOffers(): Promise<readonly FreeOffer[]>;
}

/** In-memory implementation for tests and local use. Not a production store. */
export function createInMemoryFreeOfferStore(): FreeOfferStore {
  let active: FreeOffer[] = [];

  return {
    replaceActiveOffers(supplier, offers) {
      const kept = active.filter((offer) => offer.supplier !== supplier);
      active = [...kept, ...offers];
      return Promise.resolve();
    },
    listActiveOffers() {
      return Promise.resolve([...active]);
    },
  };
}
