import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { newId } from '../../../shared/id';

/**
 * Games a person says they claimed in the store. The application does not see the store account, so
 * this is their word, not a check. Each person has their own store account, hence one mark each.
 */
export interface ManualClaimOwner {
  householdId: string;
  userId: string;
}

const accountRefOf = (owner: ManualClaimOwner): string => `manual:${owner.userId}`;

export class ManualClaims {
  constructor(private readonly prisma: Pick<PrismaService, '$transaction' | 'claimAttempt' | 'freeOfferCatalogEntry'>) {}

  async claimedKeys(owner: ManualClaimOwner, offerKeys: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.claimAttempt.findMany({
      where: { ...this.scope(owner), offerKey: { in: [...offerKeys] } },
      select: { offerKey: true },
    });
    return new Set(rows.map((row) => row.offerKey));
  }

  /** False when the offer is not in the catalogue. Marking twice, even at the same time, keeps one record. */
  async mark(owner: ManualClaimOwner, offerKey: string, now: Date): Promise<boolean> {
    const offer = await this.prisma.freeOfferCatalogEntry.findUnique({ where: { key: offerKey }, select: { supplier: true } });
    if (!offer) return false;

    const scope = this.scope(owner);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`game-claim:${owner.householdId}:${owner.userId}:${offerKey}`}))`;
      if ((await tx.claimAttempt.count({ where: { ...scope, offerKey } })) > 0) return;
      await tx.claimAttempt.create({
        data: { id: newId(), ...scope, supplier: offer.supplier, offerKey, attemptNumber: 1, occurredAt: now },
      });
    });
    return true;
  }

  async unmark(owner: ManualClaimOwner, offerKey: string): Promise<void> {
    await this.prisma.claimAttempt.deleteMany({ where: { ...this.scope(owner), offerKey } });
  }

  private scope(owner: ManualClaimOwner) {
    return { householdId: owner.householdId, accountRef: accountRefOf(owner), status: 'CLAIMED' as const };
  }
}
