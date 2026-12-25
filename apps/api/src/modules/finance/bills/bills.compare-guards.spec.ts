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
});
