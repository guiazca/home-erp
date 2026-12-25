/**
 * Domain rules for free-offer notifications.
 *
 * Pure functions only: no I/O, no Prisma types, no network. Each offer is
 * announced once and, when it is temporary or a trial, warned once before it
 * expires, so the owner is not flooded with repeated notifications.
 */

import type { FreeOffer } from './free-offer';

/** Window before the end date in which a temporary offer triggers an expiry warning. */
export const EXPIRY_WARNING_WINDOW_MS = 24 * 60 * 60 * 1000;

export type FreeOfferAlertReason = 'new-free-offer' | 'expiring-soon';

export type FreeOfferAlertSkipReason = 'duplicate' | 'expired' | 'not-started' | 'already-owned';

export interface FreeOfferAlertInput {
  offer: FreeOffer;
  now: Date;
  /** Keys produced by offerAlertKey for notifications already sent. */
  alreadyAlertedKeys: ReadonlySet<string>;
  /** True when the owner already has the game, so no notification is useful. */
  isOwned?: boolean;
}

export type FreeOfferAlertDecision =
  { status: 'alert'; reason: FreeOfferAlertReason; key: string } | { status: 'skip'; reason: FreeOfferAlertSkipReason; key: string };

/** Stable dedup key: one notification per offer and reason. */
export function offerAlertKey(offer: FreeOffer, reason: FreeOfferAlertReason): string {
  return `${offer.supplier}:${offer.supplierId}:${reason}`;
}

/**
 * Decides whether a free offer should notify the owner now.
 * Order: already owned, not started, expired, expiry warning (temporary and trial only),
 * then the first announcement. Already-sent notifications are skipped as duplicates.
 */
export function evaluateFreeOfferAlert(input: FreeOfferAlertInput): FreeOfferAlertDecision {
  const { offer, now, alreadyAlertedKeys, isOwned = false } = input;
  const announceKey = offerAlertKey(offer, 'new-free-offer');
  const warningKey = offerAlertKey(offer, 'expiring-soon');

  if (isOwned) {
    return { status: 'skip', reason: 'already-owned', key: announceKey };
  }

  if (offer.startsAt !== null && offer.startsAt.getTime() > now.getTime()) {
    return { status: 'skip', reason: 'not-started', key: announceKey };
  }

  if (offer.endsAt !== null && offer.endsAt.getTime() <= now.getTime()) {
    return { status: 'skip', reason: 'expired', key: announceKey };
  }

  const isTimeLimited = offer.kind !== 'permanent';
  const expiresWithinWindow = offer.endsAt !== null && offer.endsAt.getTime() - now.getTime() <= EXPIRY_WARNING_WINDOW_MS;

  if (isTimeLimited && expiresWithinWindow) {
    if (alreadyAlertedKeys.has(warningKey)) {
      return { status: 'skip', reason: 'duplicate', key: warningKey };
    }

    return { status: 'alert', reason: 'expiring-soon', key: warningKey };
  }

  if (alreadyAlertedKeys.has(announceKey)) {
    return { status: 'skip', reason: 'duplicate', key: announceKey };
  }

  return { status: 'alert', reason: 'new-free-offer', key: announceKey };
}
