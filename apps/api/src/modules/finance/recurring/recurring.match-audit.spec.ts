import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const CHARGE = '00000000-0000-4000-8000-0000000000f1';
const TX = '00000000-0000-4000-8000-0000000000f2';
const ACTOR = '00000000-0000-4000-8000-0000000000a1';

/** A matchable charge and a matchable movement; enough rows for matchCharge to run to the end. */
function makeService() {
  const auditCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({}));
  const tx = {
    $queryRaw: vi.fn(async () => []),
    expectedCharge: {
      findFirst: vi.fn(async () => ({ id: CHARGE })),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async () => ({
        id: CHARGE,
        currency: 'EUR',
        expectedAmount: null,
        rule: { name: 'Água', variancePercent: { toString: () => '10' } },
      })),
    },
    transaction: {
      findFirst: vi.fn(async () => ({
        id: TX,
        status: 'POSTED',
        kind: 'EXPENSE',
        expectedChargeId: null,
        postings: [{ categoryId: 'cat', currency: 'EUR', amount: { abs: () => ({ greaterThan: () => false, minus: () => ({}) }), toString: () => '-30' } }],
      })),
      update: vi.fn(async () => ({})),
    },
    reviewItem: { updateMany: vi.fn(async () => ({ count: 0 })), create: vi.fn(async () => ({})) },
    discrepancy: { create: vi.fn(async () => ({})) },
    auditEvent: { create: auditCreate },
  };
  const prisma = {
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { service: new RecurringService(prisma as unknown as PrismaService), auditCreate };
}

describe('matchCharge leaves an audit trail with its actor (FIN-13)', () => {
  it('writes an audit event naming the actor who linked the movement to the charge', async () => {
    const { service, auditCreate } = makeService();

    await service.matchCharge(H, CHARGE, TX, ACTOR);

    const args = auditCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }] | undefined;
    const data = args?.[0].data;
    expect(data).toMatchObject({ householdId: H, actorId: ACTOR, action: 'recurring.charge.matched', entityId: CHARGE });
  });
});
