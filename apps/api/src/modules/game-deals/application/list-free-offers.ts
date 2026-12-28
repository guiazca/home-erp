/**
 * Lists the active free offers for the owner's screen, each with its claim eligibility.
 *
 * The catalogue is public store data, so the list has no household. Eligibility is
 * computed with no owned games: no store account is linked yet, so nothing is known
 * to be owned. When accounts exist, the caller passes their owned keys instead.
 */

import { planClaims, type ClaimPlanItem } from '../domain/claim-plan';
import type { FreeOfferStore } from '../domain/free-offer-store';

export interface ListFreeOffersDeps {
  store: FreeOfferStore;
  now: () => Date;
}

/** Public shape of one offer. Dates travel as ISO strings, money is not present (free offers only). */
export interface FreeOfferView {
  key: string;
  supplier: string;
  supplierId: string;
  title: string;
  url: string;
  kind: ClaimPlanItem['offer']['kind'];
  startsAt: string | null;
  endsAt: string | null;
  eligibility: ClaimPlanItem['eligibility'];
}

export async function listFreeOffers(deps: ListFreeOffersDeps): Promise<FreeOfferView[]> {
  const offers = await deps.store.listActiveOffers();
  const items = planClaims(offers, { ownedKeys: new Set(), now: deps.now() });

  return items.map(({ offer, eligibility }) => ({
    key: offer.key,
    supplier: offer.supplier,
    supplierId: offer.supplierId,
    title: offer.title,
    url: offer.url,
    kind: offer.kind,
    startsAt: offer.startsAt?.toISOString() ?? null,
    endsAt: offer.endsAt?.toISOString() ?? null,
    eligibility,
  }));
}
