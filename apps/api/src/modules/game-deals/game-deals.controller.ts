import { Controller, Get, Inject } from '@nestjs/common';
import { HouseholdId } from '../../platform/auth/session.guard';
import { listFreeOffers, type FreeOfferView } from './application/list-free-offers';
import type { FreeOfferStore } from './domain/free-offer-store';
import type { SupplierCheckStore } from './domain/supplier-check';
import { EPIC_SUPPLIER } from './suppliers/epic/epic-refresh';

/** Injection token for the public catalogue of free offers. */
export const FREE_OFFER_STORE = Symbol('FREE_OFFER_STORE');
/** Injection token for the last read of each store. */
export const SUPPLIER_CHECK_STORE = Symbol('SUPPLIER_CHECK_STORE');

export interface FreeOffersResponse {
  offers: FreeOfferView[];
  /** Last successful read of the store; null when it was never read. */
  lastReadAt: string | null;
  /** True when the last attempt to read the store failed, so the list may be out of date. */
  readFailed: boolean;
  /** The last read worked but the store listed no free game. */
  noOffers: boolean;
}

@Controller('game-deals')
export class GameDealsController {
  constructor(
    @Inject(FREE_OFFER_STORE) private readonly store: FreeOfferStore,
    @Inject(SUPPLIER_CHECK_STORE) private readonly checks: SupplierCheckStore,
  ) {}

  /** The catalogue is public, but the call still needs a session: the household is required. */
  @Get('free-offers')
  async freeOffers(@HouseholdId() _householdId: string): Promise<FreeOffersResponse> {
    const [offers, check] = await Promise.all([
      listFreeOffers({ store: this.store, now: () => new Date() }),
      this.checks.find(EPIC_SUPPLIER),
    ]);
    return {
      offers,
      lastReadAt: check?.lastSuccessAt?.toISOString() ?? null,
      readFailed: Boolean(check?.lastFailure) && check?.lastFailure !== 'no-offers',
      noOffers: check?.lastFailure === 'no-offers',
    };
  }
}
