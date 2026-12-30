import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Post, Put } from '@nestjs/common';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { Auth } from '../../platform/auth/session.guard';
import { listFreeOffers, type FreeOfferView } from './application/list-free-offers';
import { ManualClaims } from './claims/manual-claims';
import { Wishlist, type WishlistItemView } from './wishlist/wishlist';
import type { FreeOfferStore } from './domain/free-offer-store';
import type { SupplierCheckStore } from './domain/supplier-check';
import { EPIC_SUPPLIER } from './suppliers/epic/epic-refresh';
import { STEAM_SUPPLIER } from './suppliers/steam/steam-refresh';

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
  /** Each store's last read, so the screen can say which one is out of date. */
  stores: StoreStatus[];
}

export interface StoreStatus {
  supplier: string;
  lastReadAt: string | null;
  readFailed: boolean;
  noOffers: boolean;
}

function storeStatus(check: { lastSuccessAt: Date | null; lastFailure: string | null } | null): Omit<StoreStatus, 'supplier'> {
  return {
    lastReadAt: check?.lastSuccessAt?.toISOString() ?? null,
    readFailed: Boolean(check?.lastFailure) && check?.lastFailure !== 'no-offers',
    noOffers: check?.lastFailure === 'no-offers',
  };
}

@Controller('game-deals')
export class GameDealsController {
  constructor(
    @Inject(FREE_OFFER_STORE) private readonly store: FreeOfferStore,
    @Inject(SUPPLIER_CHECK_STORE) private readonly checks: SupplierCheckStore,
    private readonly claims: ManualClaims,
    private readonly wishlist: Wishlist,
  ) {}

  /** The catalogue is public; what the person marked as claimed is theirs only. */
  @Get('free-offers')
  async freeOffers(@Auth() auth: AuthenticatedContext): Promise<FreeOffersResponse> {
    const [offers, epic, steam] = await Promise.all([
      listFreeOffers({ store: this.store, now: () => new Date(), ownedKeys: (keys) => this.claims.claimedKeys(auth, keys) }),
      this.checks.find(EPIC_SUPPLIER),
      this.checks.find(STEAM_SUPPLIER),
    ]);
    return {
      offers,
      lastReadAt: epic?.lastSuccessAt?.toISOString() ?? null,
      readFailed: Boolean(epic?.lastFailure) && epic?.lastFailure !== 'no-offers',
      noOffers: epic?.lastFailure === 'no-offers',
      stores: [
        { supplier: EPIC_SUPPLIER, ...storeStatus(epic) },
        { supplier: STEAM_SUPPLIER, ...storeStatus(steam) },
      ],
    };
  }

  /** The person says they claimed the game in the store. Nothing is sent to the store. */
  @Put('free-offers/:key/claimed')
  @HttpCode(204)
  async markClaimed(@Auth() auth: AuthenticatedContext, @Param('key') key: string): Promise<void> {
    if (!(await this.claims.mark(auth, key, new Date()))) throw new NotFoundException({ messageCode: 'GAME_DEALS_OFFER_NOT_FOUND' });
  }

  @Delete('free-offers/:key/claimed')
  @HttpCode(204)
  async unmarkClaimed(@Auth() auth: AuthenticatedContext, @Param('key') key: string): Promise<void> {
    await this.claims.unmark(auth, key);
  }

  /** The games this person wants to follow. Only their own list, never the household's. */
  @Get('wishlist')
  async listWishlist(@Auth() auth: AuthenticatedContext): Promise<WishlistItemView[]> {
    return this.wishlist.list(auth);
  }

  @Post('wishlist')
  async addToWishlist(@Auth() auth: AuthenticatedContext, @Body() body: { title?: unknown }): Promise<WishlistItemView> {
    const entry = await this.wishlist.add(auth, body?.title, new Date());
    if (!entry) throw new BadRequestException({ messageCode: 'GAME_DEALS_WISHLIST_TITLE_INVALID' });
    return entry;
  }

  @Delete('wishlist/:id')
  @HttpCode(204)
  async removeFromWishlist(@Auth() auth: AuthenticatedContext, @Param('id') id: string): Promise<void> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid || !(await this.wishlist.remove(auth, id))) {
      throw new NotFoundException({ messageCode: 'GAME_DEALS_WISHLIST_ITEM_NOT_FOUND' });
    }
  }
}
