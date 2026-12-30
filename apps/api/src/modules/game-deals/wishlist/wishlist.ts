import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';
import { normalizeWishlistTitle } from '../domain/wishlist-title';

/** One person's wishlist. Every read and write is scoped to their household and their user. */
export interface WishlistOwner {
  householdId: string;
  userId: string;
}

export interface WishlistItemView {
  id: string;
  title: string;
  createdAt: string;
}

export class Wishlist {
  constructor(private readonly prisma: Pick<PrismaService, 'wishlistEntry'>) {}

  async list(owner: WishlistOwner): Promise<WishlistItemView[]> {
    const rows = await this.prisma.wishlistEntry.findMany({
      where: this.scope(owner),
      orderBy: [{ titleKey: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true, createdAt: true },
    });
    return rows.map((row) => ({ id: row.id, title: row.title, createdAt: row.createdAt.toISOString() }));
  }

  /** Null when the title cannot be used. Adding a game already listed returns the existing entry. */
  async add(owner: WishlistOwner, input: unknown, now: Date): Promise<WishlistItemView | null> {
    const normalized = normalizeWishlistTitle(input);
    if (!normalized) return null;

    const row = await this.prisma.wishlistEntry.upsert({
      where: {
        householdId_userId_titleKey: { householdId: owner.householdId, userId: owner.userId, titleKey: normalized.titleKey },
      },
      create: { id: newId(), ...this.scope(owner), title: normalized.title, titleKey: normalized.titleKey, createdAt: now },
      update: {},
      select: { id: true, title: true, createdAt: true },
    });
    return { id: row.id, title: row.title, createdAt: row.createdAt.toISOString() };
  }

  /** False when the entry does not exist for this person, so another household cannot remove it. */
  async remove(owner: WishlistOwner, id: string): Promise<boolean> {
    const { count } = await this.prisma.wishlistEntry.deleteMany({ where: { ...this.scope(owner), id } });
    return count > 0;
  }

  private scope(owner: WishlistOwner) {
    return { householdId: owner.householdId, userId: owner.userId };
  }
}
