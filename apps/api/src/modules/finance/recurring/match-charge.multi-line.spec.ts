import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

// Regression for senior review 01b FIN-106: a movement with two category lines has no single line to
// compare the charge with, so the variance was computed on an arbitrary one. Such a match is refused.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const CHARGE = '00000000-0000-4000-8000-0000000000c1';
const TRANSACTION = '00000000-0000-4000-8000-0000000000e1';

function build(postings: Array<{ currency: string; amount: Prisma.Decimal; categoryId: string }>) {
  const updateMany = vi.fn((_args: unknown) => Promise.resolve({ count: 1 }));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    expectedCharge: {
      findFirst: vi.fn(() => Promise.resolve({ id: CHARGE })),
      updateMany,
    },
    transaction: {
      findFirst: vi.fn(() => Promise.resolve({ id: TRANSACTION, kind: 'EXPENSE', status: 'ACTIVE', expectedChargeId: null, postings })),
      update: vi.fn((_args: unknown) => Promise.resolve({})),
    },
  };
  const prisma = { $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)) } as unknown as PrismaService;
  return { service: new RecurringService(prisma), updateMany };
}

describe('RecurringService.matchCharge with several category lines (senior review 01b FIN-106)', () => {
  it('refuses a movement with two category lines before it settles the charge', async () => {
    const { service, updateMany } = build([
      { currency: 'EUR', amount: new Prisma.Decimal(-20), categoryId: 'cat-a' },
      { currency: 'EUR', amount: new Prisma.Decimal(-10), categoryId: 'cat-b' },
    ]);

    await expect(service.matchCharge(HOUSEHOLD, CHARGE, TRANSACTION)).rejects.toBeInstanceOf(BadRequestException);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
