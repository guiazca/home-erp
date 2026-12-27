/**
 * One free-offer check: refresh the supplier catalogue, then decide which
 * notifications are due. Sending them is not done here.
 *
 * Rules:
 * - A failed refresh does not stop the check. The stored catalogue is still
 *   evaluated, and the refresh outcome is reported so the caller can warn.
 * - Each decision uses the same alert rules as the domain (`evaluateFreeOfferAlert`),
 *   so duplicates, expired offers and owned games are never announced.
 * - The caller must record the keys of the alerts it actually sends. Without that,
 *   the next run would announce them again.
 * - Store errors are not swallowed: an empty result would look like "no offers".
 *
 * No timers and no network here: the caller provides the refresh and the store.
 */

import type { EpicRefreshResult } from '../suppliers/epic/epic-refresh';
import { evaluateFreeOfferAlert, type FreeOfferAlertReason, type FreeOfferAlertSkipReason } from '../domain/offer-alert';
import type { FreeOffer } from '../domain/free-offer';

export interface FreeOfferCheckDeps {
  /** Refreshes the catalogue of one supplier. A non-ok outcome does not stop the check. */
  refresh: () => Promise<EpicRefreshResult>;
  /** Active offers in the catalogue, public data without household. */
  listActiveOffers: () => Promise<readonly FreeOffer[]>;
  /** Alert keys already sent (see `offerAlertKey`). Owned by the caller's persistence. */
  alreadyAlertedKeys: () => Promise<ReadonlySet<string>>;
  /** True when the owner already has the game. Household data stays with the caller. */
  isOwned: (offer: FreeOffer) => boolean;
  now: () => Date;
}

export interface FreeOfferCheckAlert {
  offer: FreeOffer;
  reason: FreeOfferAlertReason;
  key: string;
}

export interface FreeOfferCheckResult {
  refresh: EpicRefreshResult;
  /** Notifications due now, in catalogue order. */
  alerts: FreeOfferCheckAlert[];
  /** Count of offers not announced, by reason. */
  skipped: Partial<Record<FreeOfferAlertSkipReason, number>>;
}

export async function runFreeOfferCheck(deps: FreeOfferCheckDeps): Promise<FreeOfferCheckResult> {
  const refresh = await deps.refresh();
  const offers = await deps.listActiveOffers();
  const alreadyAlerted = await deps.alreadyAlertedKeys();
  const now = deps.now();

  const alerts: FreeOfferCheckAlert[] = [];
  const skipped: Partial<Record<FreeOfferAlertSkipReason, number>> = {};

  for (const offer of offers) {
    const decision = evaluateFreeOfferAlert({
      offer,
      now,
      alreadyAlertedKeys: alreadyAlerted,
      isOwned: deps.isOwned(offer),
    });

    if (decision.status === 'alert') {
      alerts.push({ offer, reason: decision.reason, key: decision.key });
    } else {
      skipped[decision.reason] = (skipped[decision.reason] ?? 0) + 1;
    }
  }

  return { refresh, alerts, skipped };
}
