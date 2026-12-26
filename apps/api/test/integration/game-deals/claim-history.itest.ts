/**
 * Claim history against a real PostgreSQL (schema game_deals). Synthetic data only.
 * Needs TEST_DATABASE_URL pointing at a disposable loopback database ending in "_it".
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../helpers';
import { createPrismaClaimHistoryStore } from '../../../src/modules/game-deals/claims/claim-history.prisma-store';
import type { ClaimAttempt } from '../../../src/modules/game-deals/domain/claim-attempt';

const { prisma } = connect();
const store = createPrismaClaimHistoryStore(prisma as unknown as Parameters<typeof createPrismaClaimHistoryStore>[0]);

const HOUSEHOLD_A = '00000000-0000-4000-8000-00000000000a';
const HOUSEHOLD_B = '00000000-0000-4000-8000-00000000000b';

function attempt(householdId: string, attemptNumber: number, minutes: number): ClaimAttempt {
  return {
    householdId,
    accountRef: 'synthetic-account-1',
    supplier: 'epic',
    offerKey: `epic:synthetic-${attemptNumber}`,
    status: 'FAILED',
    attemptNumber,
    errorCode: 'NETWORK_TIMEOUT',
    occurredAt: new Date(Date.UTC(2026, 11, 24, 12, minutes)),
  };
}

describe('game deals claim history (PostgreSQL)', () => {
  beforeEach(async () => {
    await prisma.claimAttempt.deleteMany({});
  });

  afterAll(async () => {
    await prisma.claimAttempt.deleteMany({});
  });

  it('lists the newest attempts first and respects the limit', async () => {
    await store.record(attempt(HOUSEHOLD_A, 1, 0));
    await store.record(attempt(HOUSEHOLD_A, 2, 5));
    await store.record(attempt(HOUSEHOLD_A, 3, 10));

    const listed = await store.listForHousehold(HOUSEHOLD_A, 2);

    expect(listed.map((a) => a.attemptNumber)).toEqual([3, 2]);
  });

  it('never returns another household attempts (negative isolation test)', async () => {
    await store.record(attempt(HOUSEHOLD_A, 1, 0));
    await store.record(attempt(HOUSEHOLD_B, 1, 1));

    const listedA = await store.listForHousehold(HOUSEHOLD_A, 50);
    const listedB = await store.listForHousehold(HOUSEHOLD_B, 50);

    expect(listedA.every((a) => a.householdId === HOUSEHOLD_A)).toBe(true);
    expect(listedA).toHaveLength(1);
    expect(listedB.every((a) => a.householdId === HOUSEHOLD_B)).toBe(true);
    expect(listedB).toHaveLength(1);
  });

  it('refuses to read without a household scope', async () => {
    await expect(store.listForHousehold('', 10)).rejects.toThrow('householdId is required');
  });
});
