import { describe, expect, it } from 'vitest';
import type { FreeOffer } from '../domain/free-offer';
import { createPrismaFreeOfferStore, type CatalogRow, type FreeOfferCatalogPrisma } from './free-offer-catalog.prisma-store';

const NOW = new Date('2026-12-24T12:00:00Z');

function offer(supplierId: string, supplier = 'epic'): FreeOffer {
  return {
    key: `${supplier}:${supplierId}`,
    supplier,
    supplierId,
    title: `Synthetic ${supplierId}`,
    url: `https://store.example.test/${supplierId}`,
    kind: 'permanent',
    currency: 'EUR',
    startsAt: null,
    endsAt: new Date('2026-12-31T16:00:00Z'),
  };
}

/**
 * In-memory stand-in for the Prisma delegate. It implements only the operations the store
 * uses, with the same semantics for them. Transactions roll back on error, like PostgreSQL.
 */
function fakePrisma(initial: CatalogRow[] = []): FreeOfferCatalogPrisma & { rows: () => CatalogRow[] } {
  let rows = new Map(initial.map((row) => [row.key, { ...row }]));

  const delegate = {
    updateMany(args: { where: { supplier: string; active: boolean; key: { notIn: string[] } }; data: { active: boolean } }) {
      let count = 0;
      for (const row of rows.values()) {
        if (row.supplier === args.where.supplier && row.active === args.where.active && !args.where.key.notIn.includes(row.key)) {
          row.active = args.data.active;
          count += 1;
        }
      }
      return Promise.resolve({ count });
    },
    upsert(args: { where: { key: string }; create: CatalogRow; update: Partial<CatalogRow> }) {
      // Like PostgreSQL with NOT NULL columns: a missing required field fails the write.
      if (args.create.supplierId === undefined) {
        return Promise.reject(new Error('Null constraint violation on supplierId'));
      }
      const existing = rows.get(args.where.key);
      if (existing) {
        Object.assign(existing, args.update);
      } else {
        rows.set(args.where.key, { ...args.create });
      }
      return Promise.resolve(rows.get(args.where.key));
    },
    findMany(args: { where: { active: boolean } }) {
      return Promise.resolve(
        [...rows.values()].filter((row) => row.active === args.where.active).sort((a, b) => a.key.localeCompare(b.key)),
      );
    },
  };

  return {
    $transaction<T>(fn: (tx: { freeOfferCatalogEntry: typeof delegate }) => Promise<T>): Promise<T> {
      const snapshot = new Map([...rows].map(([k, v]) => [k, { ...v }]));
      return fn({ freeOfferCatalogEntry: delegate }).catch((error: unknown) => {
        rows = snapshot;
        throw error;
      });
    },
    rows: () => [...rows.values()],
    // The store only calls $transaction and the delegate above; the rest is a type-level stub.
    freeOfferCatalogEntry: delegate,
  };
}

describe('createPrismaFreeOfferStore', () => {
  it('stores the offers and lists them as domain offers', async () => {
    const prisma = fakePrisma();
    const store = createPrismaFreeOfferStore(prisma);

    await store.replaceActiveOffers('epic', [offer('a')], NOW);

    expect(await store.listActiveOffers()).toEqual([offer('a')]);
  });

  it('deactivates the supplier offers that are no longer listed', async () => {
    const prisma = fakePrisma();
    const store = createPrismaFreeOfferStore(prisma);
    await store.replaceActiveOffers('epic', [offer('a'), offer('b')], NOW);

    await store.replaceActiveOffers('epic', [offer('a')], NOW);

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:a']);
  });

  it('does not deactivate offers from another supplier', async () => {
    const prisma = fakePrisma();
    const store = createPrismaFreeOfferStore(prisma);
    await store.replaceActiveOffers('steam', [offer('999', 'steam')], NOW);

    await store.replaceActiveOffers('epic', [], NOW);

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['steam:999']);
  });

  it('reactivates an offer that the supplier lists again', async () => {
    const prisma = fakePrisma();
    const store = createPrismaFreeOfferStore(prisma);
    await store.replaceActiveOffers('epic', [offer('a')], NOW);
    await store.replaceActiveOffers('epic', [], NOW);

    await store.replaceActiveOffers('epic', [offer('a')], NOW);

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:a']);
  });

  it('keeps the previous catalogue when a write fails halfway', async () => {
    const prisma = fakePrisma();
    const store = createPrismaFreeOfferStore(prisma);
    await store.replaceActiveOffers('epic', [offer('a')], NOW);

    const broken = { ...offer('b'), supplierId: undefined } as unknown as FreeOffer;

    await expect(store.replaceActiveOffers('epic', [broken], NOW)).rejects.toThrow();

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:a']);
  });
});
