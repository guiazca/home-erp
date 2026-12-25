import type { ClaimAttempt, ClaimStatus } from '../domain/claim-attempt';

/** Row shape of `game_deals.claim_attempts` (see prisma/game-deals.prisma). */
export interface ClaimAttemptRow {
  householdId: string;
  accountRef: string;
  supplier: string;
  offerKey: string;
  status: ClaimStatus;
  attemptNumber: number;
  errorCode: string | null;
  occurredAt: Date;
}

/** The subset of the Prisma delegate this store uses. The real client satisfies it. */
export interface ClaimAttemptDelegate {
  create(args: { data: ClaimAttemptRow }): Promise<unknown>;
  findMany(args: {
    where: { householdId: string };
    orderBy: { occurredAt: 'desc' };
    take: number;
  }): Promise<ClaimAttemptRow[]>;
}

export interface ClaimHistoryPrisma {
  claimAttempt: ClaimAttemptDelegate;
}

export interface ClaimHistoryStore {
  record(attempt: ClaimAttempt): Promise<void>;
  listForHousehold(householdId: string, limit: number): Promise<ClaimAttempt[]>;
}

function requireHousehold(householdId: string): void {
  if (!householdId) {
    throw new Error('householdId is required for game deals claim history');
  }
}

/**
 * PostgreSQL-backed claim history. Every read is scoped by `householdId`; the store
 * refuses to run without one, so a missing scope cannot leak another household's rows.
 */
export function createPrismaClaimHistoryStore(prisma: ClaimHistoryPrisma): ClaimHistoryStore {
  return {
    async record(attempt) {
      requireHousehold(attempt.householdId);
      await prisma.claimAttempt.create({ data: { ...attempt } });
    },

    async listForHousehold(householdId, limit) {
      requireHousehold(householdId);
      const rows = await prisma.claimAttempt.findMany({
        where: { householdId },
        orderBy: { occurredAt: 'desc' },
        take: limit,
      });
      return rows.map((row) => ({ ...row }));
    },
  };
}
