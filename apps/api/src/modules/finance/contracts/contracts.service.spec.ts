import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { assertDateOrder, ContractsService, maskCustomerRef } from './contracts.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H_A = '00000000-0000-4000-8000-00000000000a';
const H_B = '00000000-0000-4000-8000-00000000000b';
const PROVIDER = '00000000-0000-4000-8000-0000000000d1';

function build() {
  const stored = {
    startDate: new Date('2026-01-01'),
    priceType: 'FIXED',
    contractedAmount: null,
    discountAmount: null,
    promoEndsOn: null,
    toleranceAmount: 0,
  };
  const tx = {
    contract: {
      create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve(stored)),
      update: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve(stored)),
      findFirstOrThrow: vi.fn(() => Promise.resolve(stored)),
    },
    contractPriceVersion: { create: vi.fn() },
    $queryRaw: vi.fn(() => Promise.resolve([])),
    auditEvent: { create: vi.fn() },
  };
  const contractFind = vi.fn(({ where }: { where: { id: string; householdId: string } }) =>
    Promise.resolve(where.householdId === H_A ? { id: where.id, startDate: new Date('2026-01-01'), endDate: null } : null),
  );
  const prisma = {
    household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
    provider: {
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(where.householdId === H_A ? { id: PROVIDER } : null),
      ),
    },
    contract: { findFirst: contractFind, findMany: vi.fn((_a: { where: unknown }) => Promise.resolve([])) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { service: new ContractsService(prisma as unknown as PrismaService), tx, prisma, contractFind };
}

const base = { providerId: PROVIDER, name: 'Electricity', currency: 'eur', startDate: '2026-01-01' };

describe('contracts helpers', () => {
  it('masks the customer reference', () => {
    expect(maskCustomerRef('1234567890')).toBe('****7890');
    expect(maskCustomerRef('abc')).toBe('****');
    expect(maskCustomerRef(null)).toBeNull();
  });

  it('refuses an end date before the start date', () => {
    expect(() => assertDateOrder('2026-05-01', '2026-04-30')).toThrow(BadRequestException);
    expect(() => assertDateOrder('2026-05-01', '2026-05-01')).not.toThrow();
    expect(() => assertDateOrder('2026-05-01', null)).not.toThrow();
  });
});

describe('ContractsService', () => {
  it('creates a contract with normalised money and currency, and audits it', async () => {
    const { service, tx } = build();
    await service.create(H_A, { ...base, contractedAmount: '39.9' });
    const data = tx.contract.create.mock.calls[0]![0].data;
    expect(data.householdId).toBe(H_A);
    expect(data.contractedAmount).toBe('39.900000');
    expect(data.currency).toBe('EUR');
    expect(tx.auditEvent.create).toHaveBeenCalledOnce();
  });

  it('refuses an amount with more decimals than its currency has, as decision D8 requires (senior review, 01b FIN-37)', async () => {
    const { service, tx } = build();
    await expect(service.create(H_A, { ...base, contractedAmount: '39.999' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(H_A, { ...base, toleranceAmount: '0.001' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.contract.create).not.toHaveBeenCalled();
  });

  it('refuses a provider from another household', async () => {
    const { service, tx } = build();
    await expect(service.create(H_B, base)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.contract.create).not.toHaveBeenCalled();
  });

  it('refuses an end date before the start date on create', async () => {
    const { service, tx } = build();
    await expect(service.create(H_A, { ...base, endDate: '2025-12-31' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.contract.create).not.toHaveBeenCalled();
  });

  it('never updates a contract of another household', async () => {
    const { service, tx, contractFind } = build();
    await expect(service.update(H_B, 'c1', { isActive: false })).rejects.toBeInstanceOf(NotFoundException);
    expect(contractFind.mock.calls[0]![0].where.householdId).toBe(H_B);
    expect(tx.contract.update).not.toHaveBeenCalled();
  });

  it('counts a lock-in duration from the start date and stores the computed end', async () => {
    const { service, tx } = build();
    await service.create(H_A, { ...base, lockInMonths: 12 });
    expect(tx.contract.create.mock.calls[0]![0].data.lockInUntil).toEqual(new Date(Date.UTC(2026, 11, 31)));
  });

  it('refuses a lock-in given both as a duration and as a date', async () => {
    const { service, tx } = build();
    await expect(service.create(H_A, { ...base, lockInMonths: 12, lockInUntil: '2026-12-31' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.contract.create).not.toHaveBeenCalled();
  });

  it('clears the stored lock-in on update when the duration is null', async () => {
    const { service, tx } = build();
    await service.update(H_A, 'c1', { lockInMonths: null });
    expect(tx.contract.update.mock.calls[0]![0].data.lockInUntil).toBeNull();
  });

  it('validates the new end date against the stored start date on update', async () => {
    const { service, tx } = build();
    await expect(service.update(H_A, 'c1', { endDate: '2025-06-01' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.contract.update).not.toHaveBeenCalled();
  });

  it('lists only the household contracts', async () => {
    const { service, prisma } = build();
    await service.list(H_A);
    expect(prisma.contract.findMany.mock.calls[0]![0].where).toEqual({ householdId: H_A });
  });
});
