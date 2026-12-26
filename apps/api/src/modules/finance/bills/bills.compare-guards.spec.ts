import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { BillsService } from './bills.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const HH = '00000000-0000-4000-8000-00000000000a';
const CUR = '00000000-0000-4000-8000-0000000000c1';
const PRV = '00000000-0000-4000-8000-0000000000b1';

const D = (v: string) => new Prisma.Decimal(v);

function bill(id: string) {
  return {
    id,
    householdId: HH,
    providerId: 'prov1',
    contractId: 'ctr1',
    currency: 'EUR',
    periodStart: new Date('2026-10-01T00:00:00Z'),
    periodEnd: new Date('2026-10-31T00:00:00Z'),
    totalAmount: D('60'),
    consumption: D('300'),
    consumptionUnit: 'kWh',
    provider: { name: 'Fornecedor Fictício' },
    lines: [],
  };
}

function build() {
  const findFirst = vi.fn(({ where }: { where: { id?: string } }) => Promise.resolve(where.id === undefined ? bill(PRV) : bill(where.id)));
  const service = new BillsService({ bill: { findFirst } } as unknown as PrismaService);
  return { service, findFirst };
}

describe('BillsService.compareBills guards (senior review, FIN-27)', () => {
  it('refuses to compare a bill with itself', async () => {
    const { service } = build();
    await expect(service.compareBills(HH, CUR, CUR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('breaks ties between bills with the same period end by id, so the choice is deterministic', async () => {
    const { service, findFirst } = build();
    await service.compareBills(HH, CUR);
    // The automatic previous-bill lookup is the second query; it has no explicit id filter.
    const automatic = findFirst.mock.calls[1]![0] as unknown as { orderBy: unknown };
    expect(automatic.orderBy).toEqual([{ periodEnd: 'desc' }, { id: 'desc' }]);
  });

  // Regression for senior review 01b FIN-78: an explicit previous bill of another contract, or a later one,
  // was accepted. It is held to the same rules as the automatic choice.
  it('refuses an explicit previous bill of another contract of the same provider', async () => {
    const findFirst = vi.fn(({ where }: { where: { id?: string } }) => {
      if (where.id === PRV) return Promise.resolve({ ...bill(PRV), contractId: 'ctr2' });
      return Promise.resolve(bill(where.id ?? CUR));
    });
    const service = new BillsService({ bill: { findFirst } } as unknown as PrismaService);
    await expect(service.compareBills(HH, CUR, PRV)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an explicit previous bill that ends after the current one', async () => {
    const findFirst = vi.fn(({ where }: { where: { id?: string } }) => {
      if (where.id === PRV) return Promise.resolve({ ...bill(PRV), periodEnd: new Date('2026-11-30T00:00:00Z') });
      return Promise.resolve(bill(where.id ?? CUR));
    });
    const service = new BillsService({ bill: { findFirst } } as unknown as PrismaService);
    await expect(service.compareBills(HH, CUR, PRV)).rejects.toBeInstanceOf(BadRequestException);
  });
});
