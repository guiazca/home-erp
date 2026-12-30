/**
 * Free-offer catalogue against a real PostgreSQL (schema game_deals). Synthetic data only.
 * It needs TEST_DATABASE_URL pointing at a disposable test database.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../helpers';
import { createPrismaFreeOfferStore } from '../../../src/modules/game-deals/suppliers/free-offer-catalog.prisma-store';
import type { FreeOffer } from '../../../src/modules/game-deals/domain/free-offer';

const { prisma } = connect();
const store = createPrismaFreeOfferStore(prisma as unknown as Parameters<typeof createPrismaFreeOfferStore>[0]);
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

describe('free offer catalogue (PostgreSQL)', () => {
  beforeEach(async () => {
    await prisma.freeOfferCatalogEntry.deleteMany({});
  });

  afterAll(async () => {
    await prisma.freeOfferCatalogEntry.deleteMany({});
  });

  it('stores offers and lists only the active ones', async () => {
    await store.replaceActiveOffers('epic', [offer('a'), offer('b')], NOW);
    await store.replaceActiveOffers('epic', [offer('a')], NOW);

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:a']);
    const inactive = await prisma.freeOfferCatalogEntry.findMany({ where: { active: false } });
    expect(inactive.map((r) => r.key)).toEqual(['epic:b']);
  });

  it('keeps the currency of each offer, and updates it on the next read', async () => {
    await store.replaceActiveOffers('epic', [{ ...offer('a'), currency: 'USD' }], NOW);
    expect((await store.listActiveOffers()).map((o) => o.currency)).toEqual(['USD']);

    await store.replaceActiveOffers('epic', [offer('a')], NOW);
    expect((await store.listActiveOffers()).map((o) => o.currency)).toEqual(['EUR']);
  });

  it('does not change another supplier when one supplier is replaced', async () => {
    await store.replaceActiveOffers('steam', [offer('999', 'steam')], NOW);

    await store.replaceActiveOffers('epic', [], NOW);

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['steam:999']);
  });

  it('keeps the previous catalogue when the write fails', async () => {
    await store.replaceActiveOffers('epic', [offer('a')], NOW);
    const broken = { ...offer('b'), supplierId: undefined } as unknown as FreeOffer;

    await expect(store.replaceActiveOffers('epic', [broken], NOW)).rejects.toThrow();

    expect((await store.listActiveOffers()).map((o) => o.key)).toEqual(['epic:a']);
  });
});
