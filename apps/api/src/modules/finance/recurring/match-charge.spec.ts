import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const HOUSEHOLD = '00000000-0000-4000-8000-00000000000a';
const CHARGE = '00000000-0000-4000-8000-0000000000c1';
const TRANSACTION = '00000000-0000-4000-8000-0000000000e1';

/**
 * Runs matchCharge up to its conditional update. The update is refused on purpose
 * (count 0), so the test stops there and only the query shape is under test.
 */
function build() {
  const updateMany = vi.fn((_args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise.resolve({ count: 0 }));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    expectedCharge: {
      findFirst: vi.fn(() => Promise.resolve({ id: CHARGE })),
      updateMany,
    },
    transaction: {
      findFirst: vi.fn(() =>
        Promise.resolve({
          id: TRANSACTION,
          kind: 'EXPENSE',
          status: 'CLEARED',
          expectedChargeId: null,
          postings: [{ currency: 'EUR', amount: new Prisma.Decimal(-10), categoryId: 'category' }],
        }),
      ),
    },
  };
  const prisma = { $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)) } as unknown as PrismaService;
  return { service: new RecurringService(prisma), updateMany };
}

describe('RecurringService.matchCharge isolation', () => {
  it('only updates a charge that belongs to the household of the request', async () => {
    const { service, updateMany } = build();

    await expect(service.matchCharge(HOUSEHOLD, CHARGE, TRANSACTION)).rejects.toMatchObject({
      response: { messageCode: 'RECURRING_CHARGE_ALREADY_SETTLED' },
    });

    // The conditional update must carry the household, not only the id the client sent.
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]![0]).toMatchObject({ where: { id: CHARGE, rule: { householdId: HOUSEHOLD } } });
  });
});
