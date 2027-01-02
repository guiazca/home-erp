import type { AlertCollectContext, AlertDraft, AlertSource } from '../../../platform/alerts/alert-source';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { ManualClaims } from '../claims/manual-claims';
import type { FreeOfferKind } from '../domain/free-offer';
import { gameAlertDrafts, type CatalogOffer, type GameMember } from './game-alert-drafts';

/**
 * Game deals' source. Offers are public; what is personal is who follows which game and who already claimed it.
 * Each alert is for one person, so one household member's wishlist never reaches another.
 */
export class GameAlertSource implements AlertSource {
  readonly app = 'game-deals';

  constructor(
    private readonly prisma: Pick<PrismaService, 'freeOfferCatalogEntry' | 'householdMembership' | 'wishlistEntry'>,
    private readonly claims: Pick<ManualClaims, 'claimedKeys'>,
  ) {}

  async collect({ householdId, now }: AlertCollectContext): Promise<AlertDraft[]> {
    const entries = await this.prisma.freeOfferCatalogEntry.findMany({ where: { active: true } });
    if (entries.length === 0) return [];
    const offers: CatalogOffer[] = entries.map((e) => ({
      key: e.key,
      supplier: e.supplier,
      supplierId: e.supplierId,
      title: e.title,
      url: e.url,
      kind: e.kind.toLowerCase() as FreeOfferKind,
      currency: e.currency,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      createdAt: e.createdAt,
    }));
    const offerKeys = offers.map((o) => o.key);

    const memberships = await this.prisma.householdMembership.findMany({
      where: { householdId, revokedAt: null },
      select: { userId: true },
    });
    const wishlist = await this.prisma.wishlistEntry.findMany({ where: { householdId }, select: { userId: true, titleKey: true } });

    const members: GameMember[] = [];
    for (const m of memberships) {
      const owned = await this.claims.claimedKeys({ householdId, userId: m.userId }, offerKeys);
      members.push({
        userId: m.userId,
        wishlistKeys: new Set(wishlist.filter((w) => w.userId === m.userId).map((w) => w.titleKey)),
        ownedKeys: owned,
      });
    }
    return gameAlertDrafts(offers, members, now);
  }
}
