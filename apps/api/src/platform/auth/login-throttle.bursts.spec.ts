/**
 * P0 regressions. Each one was reproduced against the code of 0.3.0: the limit
 * of eight failures could be passed without spoofing any address.
 */
import { CredentialThrottle } from './credential-throttle';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as argon2 from 'argon2';
import type { AuthService as AuthServiceType } from './auth.service';
import { LoginThrottle } from './login-throttle';
import { InvitesService } from './invites.service';

const PASSWORD = 'fake-correct-password-1';
let passwordHash = '';

beforeAll(async () => {
  vi.stubEnv('SESSION_SECRET', 'fake-session-secret-for-tests-only-000000');
  vi.stubEnv('DATABASE_URL', 'postgresql://nobody@127.0.0.1:1/none');
  passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
});

async function service(): Promise<AuthServiceType> {
  const { AuthService } = await import('./auth.service');
  const prisma = {
    user: {
      findUnique: () =>
        Promise.resolve({ id: 'u', isActive: true, passwordHash, hashVersion: 1, memberships: [{ householdId: 'h', role: 'OWNER' }] }),
      update: () => Promise.resolve({}),
    },
    session: { create: () => Promise.resolve({}) },
    $queryRaw: () => Promise.resolve([]),
    $executeRaw: () => Promise.resolve(0),
    $transaction: (fn: (tx: unknown) => unknown): unknown => fn(prisma),
  };
  return new AuthService(prisma as never, {} as never, {} as never, new CredentialThrottle());
}

const statusOf = (p: Promise<unknown>) =>
  p.then(
    () => 200,
    (e: { getStatus?: () => number }) => e.getStatus?.() ?? 0,
  );
const burst = async (n: number, run: () => Promise<unknown>) => {
  const results = await Promise.all(Array.from({ length: n }, () => statusOf(run())));
  // Evaluated means the secret was checked and found wrong (401). Any other answer, such as a 500, is not evaluated (senior review, 02 L2-11).
  return { evaluated: results.filter((s) => s === 401).length, refused: results.filter((s) => s === 429).length };
};

describe('parallel attempts', () => {
  it('login: at most eight of sixty simultaneous guesses are evaluated', async () => {
    const auth = await service();
    expect(await burst(60, () => auth.login('alvo@exemplo.invalid', 'fake-wrong-password', { ipAddress: '10.0.0.1' }))).toEqual({
      evaluated: 8,
      refused: 52,
    });
    // And the correct password stays locked out until the window passes.
    expect(await statusOf(auth.login('alvo@exemplo.invalid', PASSWORD, { ipAddress: '10.0.0.1' }))).toBe(429);
  });

  it('login: a correct password clears the count, so normal use is never locked out', async () => {
    const auth = await service();
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 7; i++)
        expect(await statusOf(auth.login('dono@exemplo.invalid', 'fake-wrong-password', { ipAddress: '10.0.0.2' }))).toBe(401);
      expect(await statusOf(auth.login('dono@exemplo.invalid', PASSWORD, { ipAddress: '10.0.0.2' }))).toBe(200);
    }
  });

  it('password confirmation for destructive actions has the same limit', async () => {
    const auth = await service();
    const results = await Promise.all(
      Array.from({ length: 60 }, () => statusOf(auth.confirmPassword('u', 'fake-wrong-password', '10.0.0.3'))),
    );
    expect(results.filter((s) => s === 200)).toHaveLength(8);
    expect(results.filter((s) => s === 429)).toHaveLength(52);
  });

  it('invite preview: simultaneous unknown tokens count too', async () => {
    const prisma = { householdInvite: { count: () => new Promise((r) => setTimeout(() => r(0), 5)) } };
    const invites = new InvitesService(prisma as never, {} as never, new CredentialThrottle());
    const outcome = await burst(60, () => invites.preview('x'.repeat(43), '10.0.0.4'));
    expect(outcome.evaluated).toBeLessThanOrEqual(8);
    expect(outcome.refused).toBeGreaterThanOrEqual(52);
  });
});

describe('flooding with other keys', () => {
  it('never releases a blocked key', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 8; i++) throttle.recordFailure('ip|alvo', 1000);
    for (let i = 0; i < 20_000; i++) throttle.recordFailure(`ip|outro${i}`, 2000);
    expect(throttle.blockedFor('ip|alvo', 3000)).toBeGreaterThan(0);
  });

  it('does not reset a count that is close to the limit', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 7; i++) throttle.recordFailure('ip|alvo', 1000);
    for (let i = 0; i < 20_000; i++) throttle.recordFailure(`ip|outro${i}`, 2000);
    throttle.recordFailure('ip|alvo', 3000);
    expect(throttle.blockedFor('ip|alvo', 3001)).toBeGreaterThan(0);
  });

  it('stays bounded', () => {
    const throttle = new LoginThrottle(8, 600_000, 100);
    for (let i = 0; i < 1000; i++) throttle.recordFailure(`k${i}`, 1000);
    expect(throttle.size).toBeLessThanOrEqual(100);
  });
});
