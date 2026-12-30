import type { FreeOffer, FreeOfferKind } from '../domain/free-offer';
import type { FreeOfferStore } from '../domain/free-offer-store';

/** Row shape of the `game_deals.free_offer_catalog_entries` table (see prisma/game-deals.prisma). */
export interface CatalogRow {
  key: string;
  supplier: string;
  supplierId: string;
  title: string;
  url: string;
  kind: 'PERMANENT' | 'TEMPORARY' | 'TRIAL';
  currency: string;
  startsAt: Date | null;
  endsAt: Date | null;
  active: boolean;
  lastSeenAt: Date;
}

/** The subset of the Prisma delegate this store uses. The real client satisfies it. */
export interface CatalogDelegate {
  updateMany(args: { where: { supplier: string; active: boolean; key: { notIn: string[] } }; data: { active: boolean } }): Promise<unknown>;
  upsert(args: { where: { key: string }; create: CatalogRow; update: Partial<CatalogRow> }): Promise<unknown>;
  findMany(args: { where: { active: boolean } }): Promise<CatalogRow[]>;
}

export interface FreeOfferCatalogPrisma {
  $transaction<T>(fn: (tx: { freeOfferCatalogEntry: CatalogDelegate }) => Promise<T>): Promise<T>;
  freeOfferCatalogEntry: CatalogDelegate;
}

const KIND_TO_DB: Record<FreeOfferKind, CatalogRow['kind']> = {
  permanent: 'PERMANENT',
  temporary: 'TEMPORARY',
  trial: 'TRIAL',
};

const KIND_FROM_DB: Record<CatalogRow['kind'], FreeOfferKind> = {
  PERMANENT: 'permanent',
  TEMPORARY: 'temporary',
  TRIAL: 'trial',
};

function toRow(offer: FreeOffer, seenAt: Date): CatalogRow {
  return {
    key: offer.key,
    supplier: offer.supplier,
    supplierId: offer.supplierId,
    title: offer.title,
    url: offer.url,
    kind: KIND_TO_DB[offer.kind],
    currency: offer.currency,
    startsAt: offer.startsAt,
    endsAt: offer.endsAt,
    active: true,
    lastSeenAt: seenAt,
  };
}

/**
 * PostgreSQL-backed FreeOfferStore. Each replacement runs in one transaction, so a
 * failure part-way leaves the previous catalogue as it was.
 */
export function createPrismaFreeOfferStore(prisma: FreeOfferCatalogPrisma): FreeOfferStore {
  return {
    async replaceActiveOffers(supplier, offers, seenAt) {
      const keys = offers.map((offer) => offer.key);
      await prisma.$transaction(async (tx) => {
        const table = tx.freeOfferCatalogEntry;
        await table.updateMany({
          where: { supplier, active: true, key: { notIn: keys } },
          data: { active: false },
        });
        for (const offer of offers) {
          const row = toRow(offer, seenAt);
          const { key: _key, ...update } = row;
          await table.upsert({ where: { key: row.key }, create: row, update });
        }
      });
    },

    async listActiveOffers() {
      const rows = await prisma.freeOfferCatalogEntry.findMany({ where: { active: true } });
      return rows.map((row) => ({
        key: row.key,
        supplier: row.supplier,
        supplierId: row.supplierId,
        title: row.title,
        url: row.url,
        kind: KIND_FROM_DB[row.kind],
        currency: row.currency,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
      }));
    },
  };
}
