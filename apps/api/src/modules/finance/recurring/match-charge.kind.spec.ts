import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

// Regression for senior review 01b FIN-106: the kind of the movement (income or expense) was not compared
// with the kind of the rule's category, so a refund of 30 could settle an expense charge of 30.
const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const CHARGE = '00000000-0000-4000-8000-0000000000c1';
const TRANSACTION = '00000000-0000-4000-8000-0000000000e1';
const RULE_CATEGORY = '00000000-0000-4000-8000-0000000000ca';

function build(kind: 'EXPENSE' | 'INCOME', categoryType: 'EXPENSE' | 'INCOME') {
  const transactionUpdate = vi.fn((_args: unknown) => Promise.resolve({}));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    expectedCharge: {
      findFirst: vi.fn(() => Promise.resolve({ id: CHARGE })),
      updateMany: vi.fn((_args: unknown) => Promise.resolve({ count: 1 })),
      findUniqueOrThrow: vi.fn(() =>
        Promise.resolve({
          id: CHARGE,
          currency: 'EUR',
          expectedAmount: new Prisma.Decimal(30),
          rule: { categoryId: RULE_CATEGORY, variancePercent: new Prisma.Decimal(5), householdId: HOUSEHOLD },
        }),
      ),
    },
    transaction: {
      findFirst: vi.fn(() =>
        Promise.resolve({
          id: TRANSACTION,
          kind,
          status: 'ACTIVE',
          expectedChargeId: null,
          postings: [{ currency: 'EUR', amount: new Prisma.Decimal(kind === 'INCOME' ? 30 : -30), categoryId: 'cat-line' }],
        }),
      ),
      update: transactionUpdate,
    },
    category: {
      findFirst: vi.fn(() => Promise.resolve({ type: categoryType })),
    },
  };
  const prisma = { $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)) } as unknown as PrismaService;
  return { service: new RecurringService(prisma), transactionUpdate };
}

describe('RecurringService.matchCharge kind of the movement (senior review 01b FIN-106)', () => {
  it('refuses an income that would settle an expense charge, and links nothing', async () => {
    const { service, transactionUpdate } = build('INCOME', 'EXPENSE');

    await expect(service.matchCharge(HOUSEHOLD, CHARGE, TRANSACTION)).rejects.toMatchObject({
      response: { messageCode: 'RECURRING_SETTLE_KIND_MISMATCH' },
    });
    await expect(service.matchCharge(HOUSEHOLD, CHARGE, TRANSACTION)).rejects.toBeInstanceOf(BadRequestException);
    expect(transactionUpdate).not.toHaveBeenCalled();
  });

  it('refuses an expense that would settle an income charge', async () => {
    const { service, transactionUpdate } = build('EXPENSE', 'INCOME');

    await expect(service.matchCharge(HOUSEHOLD, CHARGE, TRANSACTION)).rejects.toMatchObject({
      response: { messageCode: 'RECURRING_SETTLE_KIND_MISMATCH' },
    });
    expect(transactionUpdate).not.toHaveBeenCalled();
  });
});
