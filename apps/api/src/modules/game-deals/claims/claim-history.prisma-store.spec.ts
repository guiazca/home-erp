import { describe, expect, it } from 'vitest';
import type { ClaimAttempt } from '../domain/claim-attempt';
import {
  createPrismaClaimHistoryStore,
  type ClaimAttemptDelegate,
  type ClaimHistoryPrisma,
} from './claim-history.prisma-store';

const HOUSEHOLD_A = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD_B = '22222222-2222-4222-8222-222222222222';

/** In-memory delegate that honours the `householdId` filter the store must always send. */
function fakeDelegate(): ClaimAttemptDelegate & { rows: Array<Record<string, unknown>> } {
  const rows: Array<Record<string, unknown>> = [];
  return {
    rows,
    create({ data }) {
      rows.push({ ...data });
      return Promise.resolve(data);
    },
    findMany({ where, take }) {
      let result = rows.filter((row) => row.householdId === where.householdId);
      result = [...result].sort((a, b) => (b.occurredAt as Date).getTime() - (a.occurredAt as Date).getTime());
      return Promise.resolve(result.slice(0, take) as never);
    },
  };
}

function prismaWith(delegate: ClaimAttemptDelegate): ClaimHistoryPrisma {
  return { claimAttempt: delegate };
}

function attempt(overrides: Partial<ClaimAttempt> = {}): ClaimAttempt {
  return {
    householdId: HOUSEHOLD_A,
    accountRef: 'epic-account-1',
    supplier: 'epic',
    offerKey: 'epic:offer-1',
    status: 'CLAIMED',
    attemptNumber: 1,
    errorCode: null,
    occurredAt: new Date('2026-12-20T10:00:00Z'),
    ...overrides,
  };
}

describe('createPrismaClaimHistoryStore', () => {
  it('records an attempt with the household and the status it had', async () => {
    const delegate = fakeDelegate();
    const store = createPrismaClaimHistoryStore(prismaWith(delegate));

    await store.record(attempt({ status: 'FAILED', attemptNumber: 2, errorCode: 'TIMEOUT' }));

    expect(delegate.rows).toHaveLength(1);
    expect(delegate.rows[0]).toMatchObject({
      householdId: HOUSEHOLD_A,
      status: 'FAILED',
      attemptNumber: 2,
      errorCode: 'TIMEOUT',
    });
  });

  it('lists only the attempts of the requested household, newest first', async () => {
    const delegate = fakeDelegate();
    const store = createPrismaClaimHistoryStore(prismaWith(delegate));
    await store.record(attempt({ occurredAt: new Date('2026-12-19T10:00:00Z') }));
    await store.record(attempt({ occurredAt: new Date('2026-12-21T10:00:00Z') }));
    await store.record(attempt({ householdId: HOUSEHOLD_B, occurredAt: new Date('2026-12-22T10:00:00Z') }));

    const listed = await store.listForHousehold(HOUSEHOLD_A, 10);

    expect(listed.map((row) => row.occurredAt.toISOString())).toEqual([
      '2026-12-21T10:00:00.000Z',
      '2026-12-19T10:00:00.000Z',
    ]);
    expect(listed.every((row) => row.householdId === HOUSEHOLD_A)).toBe(true);
  });

  it('never returns another household attempts, even when they are the only ones', async () => {
    const delegate = fakeDelegate();
    const store = createPrismaClaimHistoryStore(prismaWith(delegate));
    await store.record(attempt({ householdId: HOUSEHOLD_B }));

    expect(await store.listForHousehold(HOUSEHOLD_A, 10)).toEqual([]);
  });

  it('respects the limit', async () => {
    const delegate = fakeDelegate();
    const store = createPrismaClaimHistoryStore(prismaWith(delegate));
    for (let day = 1; day <= 5; day += 1) {
      await store.record(attempt({ occurredAt: new Date(`2026-12-0${day}T10:00:00Z`) }));
    }

    expect(await store.listForHousehold(HOUSEHOLD_A, 2)).toHaveLength(2);
  });

  it('refuses to record or list without a household', async () => {
    const store = createPrismaClaimHistoryStore(prismaWith(fakeDelegate()));

    await expect(store.record(attempt({ householdId: '' }))).rejects.toThrow(/householdId/);
    await expect(store.listForHousehold('', 10)).rejects.toThrow(/householdId/);
  });

  it('never stores credentials: the attempt shape has no secret field', () => {
    const keys = Object.keys(attempt());
    for (const forbidden of ['password', 'token', 'cookie', 'session', 'secret']) {
      expect(keys.some((key) => key.toLowerCase().includes(forbidden))).toBe(false);
    }
  });
});
