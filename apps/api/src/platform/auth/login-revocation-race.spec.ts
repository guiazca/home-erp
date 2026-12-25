/**
 * D-08 (owner decision, 25/12): a login must not win a race against the withdrawal of
 * access. Withdrawing access takes the per-user lock of `lockResetsOf` before it writes
 * the membership and ends the sessions. The login must take that same lock, before it
 * reads the memberships under its transaction, so that either the withdrawal is seen
 * (login refused) or the new session is ended by the withdrawal. The serialization itself
 * is proved against Postgres in the integration run; this spec fixes the order.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./passwords', () => ({
  CURRENT_HASH_VERSION: 1,
  MIN_PASSWORD_LENGTH: 12,
  hashPassword: (p: string) => Promise.resolve(`hash:${p}`),
  verifyPassword: (hash: string, p: string) => Promise.resolve(hash === `hash:${p}`),
}));
vi.mock('./password-reset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./password-reset')>()),
  lockResetsOf: vi.fn(() => Promise.resolve(undefined)),
}));

import { lockResetsOf } from './password-reset';
import { CredentialThrottle } from './credential-throttle';
import { AuthService } from './auth.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD_ID = '22222222-2222-4222-8222-222222222222';

function build(opts: { membershipsAtCommit: { householdId: string; role: string }[] }) {
  const order: string[] = [];
  const active = [{ householdId: HOUSEHOLD_ID, role: 'OWNER' }];
  const prisma = {
    user: {
      // First read, before the transaction: the account is active when the login starts.
      findUnique: vi.fn((args: { select?: unknown }) => {
        if (args.select) {
          // Read under the transaction, after the lock: what has been committed by then.
          order.push('read-current-memberships');
          return Promise.resolve({
            passwordHash: 'hash:pw',
            isActive: true,
            memberships: opts.membershipsAtCommit,
          });
        }
        return Promise.resolve({
          id: USER_ID,
          isActive: true,
          passwordHash: 'hash:pw',
          hashVersion: 1,
          memberships: active,
        });
      }),
      update: vi.fn(() => Promise.resolve({})),
    },
    session: { create: vi.fn(() => Promise.resolve({})) },
    $queryRaw: vi.fn(() => {
      order.push('user-row-lock');
      return Promise.resolve([]);
    }),
    $transaction: (fn: (tx: unknown) => unknown): unknown => fn(prisma),
  };
  const service = new AuthService(prisma as never, {} as never, {} as never, new CredentialThrottle());
  return { service, prisma, order };
}

describe('login against a withdrawal of access (D-08)', () => {
  beforeAll(() => {
    vi.stubEnv('SESSION_SECRET', 'fake-session-secret-for-tests-only-000000');
    vi.stubEnv('DATABASE_URL', 'postgresql://nobody@127.0.0.1:1/none');
  });
  beforeEach(() => {
    vi.mocked(lockResetsOf).mockClear();
  });

  it('takes the same per-user lock as the withdrawal, before reading the memberships', async () => {
    const lockOrder: string[] = [];
    vi.mocked(lockResetsOf).mockImplementation((_tx, userId) => {
      lockOrder.push(`lock:${userId}`);
      return Promise.resolve(undefined);
    });
    const { service, order } = build({ membershipsAtCommit: [{ householdId: HOUSEHOLD_ID, role: 'OWNER' }] });
    order.push('start');

    await service.login('alvo@exemplo.invalid', 'pw', { ipAddress: '10.0.0.1' });

    expect(lockOrder).toEqual([`lock:${USER_ID}`]);
    // The lock is taken inside the transaction, before the user row lock and the membership read.
    expect(order).toEqual(['start', 'user-row-lock', 'read-current-memberships']);
  });

  it('refuses the login when the access was withdrawn meanwhile, and creates no session', async () => {
    // The withdrawal committed between the first read and the transaction: no membership is left.
    const { service, prisma } = build({ membershipsAtCommit: [] });

    await expect(service.login('alvo@exemplo.invalid', 'pw', { ipAddress: '10.0.0.2' })).rejects.toMatchObject({
      response: { messageCode: 'AUTH_INVALID_CREDENTIALS' },
    });
    expect(prisma.session.create).not.toHaveBeenCalled();
  });
});
