/**
 * Lists the active free offers for the owner's screen, each with its claim eligibility.
 *
 * The catalogue is public store data. What the person already has comes from the caller:
 * no store account is linked, so today it is only what they marked as claimed.
 */

import { planClaims, type ClaimPlanItem } from '../domain/claim-plan';
import type { FreeOfferStore } from '../domain/free-offer-store';

export interface ListFreeOffersDeps {
  store: FreeOfferStore;
  now: () => Date;
  /** Which of these offers the person already has. */
  ownedKeys: (offerKeys: string[]) => Promise<ReadonlySet<string>>;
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
  const ownedKeys = await deps.ownedKeys(offers.map((offer) => offer.key));
  const items = planClaims(offers, { ownedKeys, now: deps.now() });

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
