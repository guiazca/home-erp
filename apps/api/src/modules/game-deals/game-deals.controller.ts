import { Controller, Get, Inject } from '@nestjs/common';
import { HouseholdId } from '../../platform/auth/session.guard';
import { listFreeOffers, type FreeOfferView } from './application/list-free-offers';
import type { FreeOfferStore } from './domain/free-offer-store';

/** Injection token for the public catalogue of free offers. */
export const FREE_OFFER_STORE = Symbol('FREE_OFFER_STORE');

@Controller('game-deals')
export class GameDealsController {
  constructor(@Inject(FREE_OFFER_STORE) private readonly store: FreeOfferStore) {}

  /** The catalogue is public, but the call still needs a session: the household is required. */
  @Get('free-offers')
  async freeOffers(@HouseholdId() _householdId: string): Promise<{ offers: FreeOfferView[] }> {
    return { offers: await listFreeOffers({ store: this.store, now: () => new Date() }) };
  }
}
