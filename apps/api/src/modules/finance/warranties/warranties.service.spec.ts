import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { AttachmentsService } from '../../../platform/attachments/attachments.service';

/** These tests never store a file: the attachments service is not called. */
const NO_ATTACHMENTS = undefined as unknown as AttachmentsService;
import { WarrantiesService } from './warranties.service';

const HOUSE_A = '00000000-0000-4000-8000-00000000000a';
const HOUSE_B = '00000000-0000-4000-8000-00000000000b';
const NOW = new Date('2027-01-01T10:00:00.000Z');

type Row = Record<string, unknown>;

/** In-memory stand-in for the Prisma calls the service makes, honouring householdId in every query. */
function fakePrisma(): PrismaService {
  const products: Row[] = [];
  const warranties: Row[] = [];
  const matches = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => row[k] === v);
  const withWarranties = (p: Row) => ({ ...p, warranties: warranties.filter((w) => w.productId === p.id) });
  const nullable = (value: unknown) => value ?? null;
  const prisma = {
    household: {
      findUniqueOrThrow: ({ where }: { where: Row }) => ({ id: where.id, timezone: 'Europe/Lisbon' }),
    },
    warrantyProduct: {
      findMany: ({ where }: { where: Row }) => products.filter((p) => matches(p, where)).map(withWarranties),
      findFirst: ({ where }: { where: Row }) => {
        const p = products.find((row) => matches(row, where));
        return p ? withWarranties(p) : null;
      },
      create: ({ data }: { data: Row }) => {
        const { warranties: nested, ...rest } = data as Row & { warranties?: { create: Row[] } };
        products.push({
          ...rest,
          brand: nullable(rest.brand),
          model: nullable(rest.model),
          storeName: nullable(rest.storeName),
          purchaseDate: nullable(rest.purchaseDate),
          deliveryDate: nullable(rest.deliveryDate),
          notes: nullable(rest.notes),
        });
        for (const w of nested?.create ?? []) warranties.push({ notes: null, ...w, productId: rest.id });
        return rest;
      },
      updateMany: ({ where, data }: { where: Row; data: Row }) => {
        const hits = products.filter((row) => matches(row, where));
        for (const row of hits) Object.assign(row, data);
        return { count: hits.length };
      },
      deleteMany: ({ where }: { where: Row }) => {
        const ids = products.filter((row) => matches(row, where)).map((row) => row.id);
        for (const id of ids) {
          products.splice(
            products.findIndex((row) => row.id === id),
            1,
          );
          for (let i = warranties.length - 1; i >= 0; i--) if (warranties[i]?.productId === id) warranties.splice(i, 1);
        }
        return Promise.resolve({ count: ids.length });
      },
    },
    auditEvent: { create: () => Promise.resolve({}) },
    warranty: {
      findFirst: ({ where }: { where: Row }) => warranties.find((row) => matches(row, where)) ?? null,
      create: ({ data }: { data: Row }) => {
        warranties.push({ notes: null, ...data });
        return Promise.resolve(data);
      },
      deleteMany: ({ where }: { where: Row }) => {
        const hits = warranties.filter((row) => matches(row, where));
        for (const row of hits) warranties.splice(warranties.indexOf(row), 1);
        return Promise.resolve({ count: hits.length });
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
  };
  return prisma as unknown as PrismaService;
}

/** The error a call rejects with; fails the test when the call does not reject. */
async function errorOf(call: Promise<unknown>): Promise<BadRequestException> {
  try {
    await call;
  } catch (error) {
    return error as BadRequestException;
  }
  throw new Error('expected the call to reject');
}

const twoYears = { kind: 'LEGAL' as const, startDate: '2026-06-01', endDate: '2028-06-01' };

describe('WarrantiesService', () => {
  it('creates a product with its warranties and computes their status from today', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    const created = await service.createProduct(
      HOUSE_A,
      {
        name: 'Máquina de lavar',
        storeName: 'Loja B',
        purchaseDate: '2026-06-01',
        warranties: [twoYears, { kind: 'EXTENDED', startDate: '2026-06-01', endDate: '2027-01-20' }],
      },
      NOW,
    );
    expect(created.name).toBe('Máquina de lavar');
    expect(created.purchaseDate).toBe('2026-06-01');
    expect(created.warranties.map((w) => [w.kind, w.status])).toEqual([
      ['EXTENDED', 'ENDING'],
      ['LEGAL', 'ACTIVE'],
    ]);
  });

  it('lists products with the nearest end first, and reports today in the household zone', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    await service.createProduct(HOUSE_A, { name: 'Longe', warranties: [twoYears] }, NOW);
    await service.createProduct(
      HOUSE_A,
      { name: 'Perto', warranties: [{ kind: 'LEGAL', startDate: '2025-01-01', endDate: '2027-01-15' }] },
      NOW,
    );
    const list = await service.list(HOUSE_A, NOW);
    expect(list.today).toBe('2027-01-01');
    expect(list.products.map((p) => p.name)).toEqual(['Perto', 'Longe']);
  });

  it('puts the warranty that still runs before the one that ended, and ended products last', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    const ended = (endDate: string) => ({ kind: 'LEGAL' as const, startDate: '2020-01-01', endDate });
    await service.createProduct(HOUSE_A, { name: 'Acabou', warranties: [ended('2024-01-01'), ended('2025-01-01')] }, NOW);
    await service.createProduct(HOUSE_A, { name: 'Sem garantia' }, NOW);
    await service.createProduct(
      HOUSE_A,
      { name: 'Com extensão', warranties: [ended('2026-01-01'), { ...twoYears, kind: 'EXTENDED' }] },
      NOW,
    );

    const { products } = await service.list(HOUSE_A, NOW);
    expect(products.map((p) => p.name)).toEqual(['Com extensão', 'Sem garantia', 'Acabou']);
    expect(products[0]?.warranties.map((w) => [w.kind, w.status])).toEqual([
      ['EXTENDED', 'ACTIVE'],
      ['LEGAL', 'ENDED'],
    ]);
    expect(products[2]?.warranties[0]?.endDate).toBe('2025-01-01');
  });

  it('never shows, changes or deletes another household product', async () => {
    const prisma = fakePrisma();
    const service = new WarrantiesService(prisma, NO_ATTACHMENTS);
    const product = await service.createProduct(HOUSE_A, { name: 'Aspirador', warranties: [twoYears] }, NOW);

    expect((await service.list(HOUSE_B, NOW)).products).toEqual([]);
    await expect(service.get(HOUSE_B, product.id, NOW)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.updateProduct(HOUSE_B, product.id, { name: 'Roubado' }, NOW)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deleteProduct(HOUSE_B, product.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.addWarranty(HOUSE_B, product.id, twoYears, NOW)).rejects.toBeInstanceOf(NotFoundException);

    const still = await service.get(HOUSE_A, product.id, NOW);
    expect(still.name).toBe('Aspirador');
  });

  it('refuses to delete a warranty of another household', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    const product = await service.createProduct(HOUSE_A, { name: 'Frigorífico', warranties: [twoYears] }, NOW);
    const warrantyId = product.warranties[0]?.id ?? '';
    await expect(service.deleteWarranty(HOUSE_B, warrantyId)).rejects.toBeInstanceOf(NotFoundException);
    expect((await service.get(HOUSE_A, product.id, NOW)).warranties).toHaveLength(1);
  });

  it('rejects an end date that is not after the start date, with its code', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    const error = await errorOf(
      service.createProduct(HOUSE_A, { name: 'X', warranties: [{ kind: 'LEGAL', startDate: '2027-01-01', endDate: '2027-01-01' }] }, NOW),
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toEqual({ messageCode: 'WARRANTY_END_BEFORE_START' });
  });

  it('rejects an impossible calendar date instead of rolling it over', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    const error = await errorOf(service.createProduct(HOUSE_A, { name: 'X', purchaseDate: '2027-02-30' }, NOW));
    expect(error.getResponse()).toEqual({ messageCode: 'DATE_INVALID' });
  });

  it('requires a name and rejects an unknown warranty kind', async () => {
    const service = new WarrantiesService(fakePrisma(), NO_ATTACHMENTS);
    const noName = await errorOf(service.createProduct(HOUSE_A, { name: '   ' }, NOW));
    expect(noName.getResponse()).toEqual({ messageCode: 'WARRANTY_NAME_REQUIRED' });
    const badKind = await errorOf(
      service.createProduct(
        HOUSE_A,
        { name: 'X', warranties: [{ kind: 'SHOP' as never, startDate: '2026-01-01', endDate: '2027-01-01' }] },
        NOW,
      ),
    );
    expect(badKind.getResponse()).toEqual({ messageCode: 'WARRANTY_KIND_INVALID' });
  });
});
