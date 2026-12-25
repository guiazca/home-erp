import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const CHARGE = '00000000-0000-4000-8000-0000000000f1';
const TX = '00000000-0000-4000-8000-0000000000f2';
const ACTOR = '00000000-0000-4000-8000-0000000000a1';

/** A matchable charge and a matchable movement; enough rows for matchCharge to run to the end. */
function makeService() {
  const auditCreate = vi.fn((_args: { data: Record<string, unknown> }) => Promise.resolve({}));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    expectedCharge: {
      findFirst: vi.fn(() => Promise.resolve({ id: CHARGE })),
      updateMany: vi.fn(() => Promise.resolve({ count: 1 })),
      findUniqueOrThrow: vi.fn(() =>
        Promise.resolve({
          id: CHARGE,
          currency: 'EUR',
          expectedAmount: null,
          rule: { name: 'Água', variancePercent: { toString: () => '10' } },
        }),
      ),
    },
    transaction: {
      findFirst: vi.fn(() =>
        Promise.resolve({
          id: TX,
          status: 'POSTED',
          kind: 'EXPENSE',
          expectedChargeId: null,
          postings: [
            {
              categoryId: 'cat',
              currency: 'EUR',
              amount: { abs: () => ({ greaterThan: () => false, minus: () => ({}) }), toString: () => '-30' },
            },
          ],
        }),
      ),
      update: vi.fn(() => Promise.resolve({})),
    },
    reviewItem: { updateMany: vi.fn(() => Promise.resolve({ count: 0 })), create: vi.fn(() => Promise.resolve({})) },
    discrepancy: { create: vi.fn(() => Promise.resolve({})) },
    auditEvent: { create: auditCreate },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)),
  };
  return { service: new RecurringService(prisma as unknown as PrismaService), auditCreate };
}

describe('matchCharge leaves an audit trail with its actor (FIN-13)', () => {
  it('writes an audit event naming the actor who linked the movement to the charge', async () => {
    const { service, auditCreate } = makeService();

    await service.matchCharge(H, CHARGE, TX, ACTOR);

    const args = auditCreate.mock.calls[0];
    const data = args?.[0].data;
    expect(data).toMatchObject({ householdId: H, actorId: ACTOR, action: 'recurring.charge.matched', entityId: CHARGE });
  });
});
