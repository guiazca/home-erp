import type { AlertDraft } from '../../../platform/alerts/alert-source';
import { evaluateFreeOfferAlert } from '../domain/offer-alert';
import { normalizeWishlistTitle } from '../domain/wishlist-title';
import type { FreeOffer } from '../domain/free-offer';

/** An offer with no end date is announced only this many days after it first appeared in the catalogue. */
export const OPEN_ENDED_NEW_DAYS = 7;
const DAY_MS = 86_400_000;

export interface CatalogOffer extends FreeOffer {
  createdAt: Date;
}

/** One person of the household, with what they follow and what they already have. */
export interface GameMember {
  userId: string;
  /** Wishlist keys (titleKey) of this person. */
  wishlistKeys: ReadonlySet<string>;
  /** Offer keys this person already claimed, so no announcement is useful. */
  ownedKeys: ReadonlySet<string>;
}

/** Free games that are true now, per person. Not read by anyone yet is not a rule: the platform keeps the read mark. */
export function gameAlertDrafts(offers: readonly CatalogOffer[], members: readonly GameMember[], now: Date): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  for (const offer of offers) {
    for (const member of members) {
      const decision = evaluateFreeOfferAlert({
        offer,
        now,
        alreadyAlertedKeys: new Set(),
        isOwned: member.ownedKeys.has(offer.key),
      });
      if (decision.status !== 'alert') continue;

      const endsAt = offer.endsAt ? offer.endsAt.toISOString() : null;
      if (
        decision.reason === 'new-free-offer' &&
        endsAt === null &&
        now.getTime() - offer.createdAt.getTime() > OPEN_ENDED_NEW_DAYS * DAY_MS
      ) {
        continue;
      }

      const ending = decision.reason === 'expiring-soon';
      const wished = member.wishlistKeys.has(normalizeWishlistTitle(offer.title)?.titleKey ?? '');
      drafts.push({
        key: `game:${member.userId}:${offer.key}:${endsAt ?? 'none'}:${ending ? 'ending' : 'new'}`,
        kind: ending ? 'GAME_ENDING' : wished ? 'GAME_WISHLIST_FREE' : 'GAME_FREE',
        params: offer.endsAt ? { name: offer.title, date: offer.endsAt.toISOString().slice(0, 10) } : { name: offer.title },
        link: '/jogos-gratis',
        userId: member.userId,
      });
    }
  }
  return drafts;
}
