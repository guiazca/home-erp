import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { PrismaPriceTrackingRepository } from './prisma-price-tracking.repository';

const HOUSE_A = '00000000-0000-4000-8000-00000000000a';
const HOUSE_B = '00000000-0000-4000-8000-00000000000b';
const ITEM_OF_B = '00000000-0000-4000-8000-0000000000b1';

/** Stub of only the Prisma delegates the repository touches, so the calls can be inspected. */
function stubPrisma(overrides: { updateManyCount?: number; ownsItem?: boolean } = {}) {
  const updateMany = vi.fn().mockResolvedValue({ count: overrides.updateManyCount ?? 0 });
  const findFirst = vi.fn().mockResolvedValue(overrides.ownsItem === false ? null : { id: ITEM_OF_B });
  const create = vi.fn().mockResolvedValue({});
  const prisma = {
    priceTrackingItem: { updateMany, findFirst },
    priceTrackingObservation: { create },
  } as unknown as PrismaService;
  return { prisma, updateMany, findFirst, create };
}

const observation = {
  id: '00000000-0000-4000-8000-0000000000c1',
  householdId: HOUSE_A,
  itemId: ITEM_OF_B,
  price: '10.00',
  currency: 'EUR',
  availability: 'IN_STOCK',
  origin: 'SCRAPER',
  observedAt: new Date('2026-12-24T12:00:00Z'),
} as never;

describe('PrismaPriceTrackingRepository', () => {
  it('fails when the item does not belong to the household, instead of saying the price was saved', async () => {
    const { prisma, updateMany } = stubPrisma({ updateManyCount: 0 });
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.updateItem(HOUSE_A, ITEM_OF_B, { lastPrice: '10.00' })).rejects.toThrow(/not found/);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ITEM_OF_B, householdId: HOUSE_A } }));
  });

  it('resolves when the household owns the item and the row was updated', async () => {
    const { prisma } = stubPrisma({ updateManyCount: 1 });
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.updateItem(HOUSE_A, ITEM_OF_B, { lastPrice: '10.00' })).resolves.toBeUndefined();
  });

  it('refuses an observation whose item belongs to another household, and writes nothing', async () => {
    const { prisma, findFirst, create } = stubPrisma({ ownsItem: false });
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.insertObservation(observation)).rejects.toThrow(/not found/);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ITEM_OF_B, householdId: HOUSE_A } }));
    expect(create).not.toHaveBeenCalled();
  });

  it('writes the observation when the household owns the item', async () => {
    const { prisma, create } = stubPrisma({ ownsItem: true });
    const repo = new PrismaPriceTrackingRepository(prisma);

    await repo.insertObservation(observation);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps HOUSE_B from touching HOUSE_A items through updateItem', async () => {
    const { prisma, updateMany } = stubPrisma({ updateManyCount: 0 });
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.updateItem(HOUSE_B, ITEM_OF_B, { lastPrice: '0.01' })).rejects.toThrow(/not found/);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ITEM_OF_B, householdId: HOUSE_B } }));
  });

  it('reads check candidates only from the given household', async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: ITEM_OF_B, lastCheckedAt: null, status: 'ACTIVE' }]);
    const prisma = { priceTrackingItem: { findMany } } as unknown as PrismaService;
    const repo = new PrismaPriceTrackingRepository(prisma);

    const candidates = await repo.listCheckCandidates(HOUSE_A);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { householdId: HOUSE_A } }));
    expect(candidates).toEqual([{ id: ITEM_OF_B, lastCheckedAt: null, status: 'ACTIVE' }]);
  });
});

describe('PrismaPriceTrackingRepository alerts', () => {
  it('marks an alert as read only inside the household, and keeps the first reading time', async () => {
    const updateMany = vi.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
    const count = vi.fn().mockResolvedValue(0);
    const prisma = { priceTrackingAlert: { updateMany, count } } as unknown as PrismaService;
    const repo = new PrismaPriceTrackingRepository(prisma);
    const readAt = new Date('2026-12-24T09:00:00Z');

    await expect(repo.markAlertRead(HOUSE_B, 'alerta-de-a', readAt)).resolves.toBe(false);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'alerta-de-a', householdId: HOUSE_B, readAt: null },
      data: { readAt },
    });
    expect(count).toHaveBeenCalledWith({ where: { id: 'alerta-de-a', householdId: HOUSE_B } });
  });

  it('reports true for an alert the household owns, even when it was read before', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const count = vi.fn().mockResolvedValue(1);
    const prisma = { priceTrackingAlert: { updateMany, count } } as unknown as PrismaService;
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.markAlertRead(HOUSE_A, 'alerta-a', new Date())).resolves.toBe(true);
  });
});

describe('PrismaPriceTrackingRepository.deleteItem', () => {
  it('deletes only the item of the household, and reports it removed', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = { priceTrackingItem: { deleteMany } } as unknown as PrismaService;
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.deleteItem(HOUSE_A, ITEM_OF_B)).resolves.toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: ITEM_OF_B, householdId: HOUSE_A } });
  });

  it('reports false, and does not claim a removal, when the household does not own the item', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const prisma = { priceTrackingItem: { deleteMany } } as unknown as PrismaService;
    const repo = new PrismaPriceTrackingRepository(prisma);

    await expect(repo.deleteItem(HOUSE_B, ITEM_OF_B)).resolves.toBe(false);
  });
});

describe('PrismaPriceTrackingRepository store state (ADR-0053 §11)', () => {
  function stubStoreStates(row: unknown = null) {
    const findFirst = vi.fn().mockResolvedValue(row);
    const upsert = vi.fn().mockResolvedValue({});
    const prisma = { priceTrackingStoreState: { findFirst, upsert } } as unknown as PrismaService;
    return { prisma, findFirst, upsert };
  }

  it('answers null when the household never limited the store', async () => {
    const { prisma, findFirst } = stubStoreStates(null);
    const repo = new PrismaPriceTrackingRepository(prisma);

    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).toBeNull();
    expect(findFirst).toHaveBeenCalledWith({ where: { householdId: HOUSE_A, storeId: 'shop.example.eu' } });
  });

  it('maps a stored limit back to the domain state', async () => {
    const since = new Date('2026-12-24T08:00:00Z');
    const { prisma } = stubStoreStates({ status: 'LIMITED', reason: 'ACCESS_CHALLENGE', since });
    const repo = new PrismaPriceTrackingRepository(prisma);

    expect(await repo.findStoreState(HOUSE_A, 'shop.example.eu')).toEqual({
      status: 'limitado',
      reason: 'access-challenge',
      since,
    });
  });

  it('saves the state keyed by household and store, never another household', async () => {
    const { prisma, upsert } = stubStoreStates();
    const repo = new PrismaPriceTrackingRepository(prisma);
    const since = new Date('2026-12-24T08:00:00Z');

    await repo.saveStoreState(HOUSE_A, 'shop.example.eu', { status: 'limitado', reason: 'access-denied', since });

    expect(upsert).toHaveBeenCalledWith({
      where: { householdId_storeId: { householdId: HOUSE_A, storeId: 'shop.example.eu' } },
      create: { householdId: HOUSE_A, storeId: 'shop.example.eu', status: 'LIMITED', reason: 'ACCESS_DENIED', since },
      update: { status: 'LIMITED', reason: 'ACCESS_DENIED', since },
    });
  });
});
