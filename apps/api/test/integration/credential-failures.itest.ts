/**
 * ADR-0025 against real PostgreSQL: the limits of failed attempts survive a
 * restart, which a new CredentialThrottle over the same database stands for.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CredentialThrottle } from '../../src/platform/auth/credential-throttle';
import { PrismaFailureStore } from '../../src/platform/auth/prisma-failure-store';
import { connect } from './helpers';

const { prisma } = connect();
const store = new PrismaFailureStore(prisma);

const restarted = async (now = Date.now()) => {
  const throttle = new CredentialThrottle(store);
  await throttle.restore(now);
  return throttle;
};
const statuses = async (throttle: CredentialThrottle, n: number, key: (i: number) => string, ip = '10.9.0.1') =>
  Promise.all(
    Array.from({ length: n }, (_, i) =>
      throttle.begin(ip, key(i)).then(
        () => 200,
        (error: { getStatus?: () => number }) => error.getStatus?.() ?? 500,
      ),
    ),
  );
const allowed = (results: number[]) => results.filter((s) => s === 200).length;

beforeEach(async () => {
  await prisma.credentialFailure.deleteMany();
});
afterAll(async () => {
  await prisma.credentialFailure.deleteMany();
  await prisma.$disconnect();
});

describe('stored failed attempts', () => {
  it('a simultaneous burst, then a restart: eight in total, none refused is stored', async () => {
    const first = await statuses(await restarted(), 60, () => 'login|x');
    expect(first.filter((s) => s === 429)).toHaveLength(52);
    expect(allowed(first)).toBe(8);
    expect(await prisma.credentialFailure.count()).toBe(8);
    expect(allowed(await statuses(await restarted(), 20, () => 'login|x'))).toBe(0);
  });

  it('the address limit survives the restart', async () => {
    expect(allowed(await statuses(await restarted(), 100, (i) => `login|u${i}`))).toBe(30);
    expect(allowed(await statuses(await restarted(), 100, (i) => `login|v${i}`))).toBe(0);
    expect(allowed(await statuses(await restarted(), 3, (i) => `login|w${i}`, '10.9.0.2'))).toBe(3);
  });

  it('a success keeps the address count and clears the account, across a restart', async () => {
    const throttle = await restarted();
    for (let i = 0; i < 7; i++) await throttle.begin('10.9.0.1', 'login|owner');
    await (await throttle.begin('10.9.0.1', 'login|owner')).succeeded();
    expect(await prisma.credentialFailure.count({ where: { accountKey: null } })).toBe(7);
    expect(allowed(await statuses(await restarted(), 100, (i) => `login|u${i}`))).toBe(23);
  });

  it('removes expired rows and ignores them', async () => {
    const old = Date.now() - 11 * 60_000;
    const throttle = new CredentialThrottle(store);
    for (let i = 0; i < 8; i++) await throttle.begin('10.9.0.1', 'login|x', old);
    expect(allowed(await statuses(await restarted(), 20, () => 'login|x'))).toBe(8);
    expect(await prisma.credentialFailure.count({ where: { failedAt: { lt: new Date(Date.now() - 10 * 60_000) } } })).toBe(0);
  });
});
