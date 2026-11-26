/**
 * QA-001, SEC-001 follow-up: restarting the API must not give an attacker a new
 * allowance of guesses. A new CredentialThrottle over the same store stands for
 * the restarted process.
 */
import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CredentialThrottle } from './credential-throttle';
import type { FailureRecord, FailureStore } from './failure-store';

class FakeStore implements FailureStore {
  rows: FailureRecord[] = [];
  delayMs = 0;
  failAdd = false;
  failRemove = false;
  private wait() {
    return new Promise<void>((resolve) => setTimeout(resolve, this.delayMs));
  }
  async add(record: FailureRecord) {
    await this.wait();
    if (this.failAdd) throw new Error('database unavailable');
    this.rows.push({ ...record });
  }
  remove(id: string) {
    if (this.failRemove) return Promise.reject(new Error('database unavailable'));
    this.rows = this.rows.filter((row) => row.id !== id);
    return Promise.resolve();
  }
  forgetAccount(accountKey: string) {
    this.rows = this.rows.map((row) => (row.accountKey === accountKey ? { ...row, accountKey: null } : row));
    return Promise.resolve();
  }
  since(date: Date) {
    return Promise.resolve(
      this.rows.filter((row) => row.failedAt >= date).sort((a, b) => a.failedAt.getTime() - b.failedAt.getTime()),
    );
  }
}

const NOW = Date.parse('2026-11-26T12:00:00Z');
const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 200;
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus();
    return 500;
  }
};
const restarted = async (store: FailureStore, now = NOW) => {
  const throttle = new CredentialThrottle(store);
  await throttle.restore(now);
  return throttle;
};
/** Number of attempts allowed through (and left counted as failures). */
const fail = async (throttle: CredentialThrottle, ip: string, keys: string[], now = NOW) => {
  let allowed = 0;
  for (const key of keys) if ((await status(Promise.resolve(throttle.begin(ip, key, now)))) === 200) allowed++;
  return allowed;
};
const repeat = (key: string, times: number) => Array<string>(times).fill(key);
const many = (prefix: string, times: number) => Array.from({ length: times }, (_, i) => `login|${prefix}${i}`);

describe('limits survive a restart of the API', () => {
  it('an account blocked before the restart is still blocked after it', async () => {
    const store = new FakeStore();
    expect(await fail(await restarted(store), 'a', repeat('login|x', 20))).toBe(8);
    expect(await fail(await restarted(store), 'a', repeat('login|x', 20))).toBe(0);
  });

  it('the address count also survives', async () => {
    const store = new FakeStore();
    expect(await fail(await restarted(store), 'a', many('u', 100))).toBe(30);
    expect(await fail(await restarted(store), 'a', many('v', 100))).toBe(0);
  });

  it('repeated restarts never add up to more than the limit', async () => {
    const store = new FakeStore();
    let allowed = 0;
    for (let round = 0; round < 10; round++) allowed += await fail(await restarted(store), 'a', repeat('login|x', 8));
    expect(allowed).toBe(8);
  });

  it('the block still ends ten minutes after the failures', async () => {
    const store = new FakeStore();
    await fail(await restarted(store), 'a', repeat('login|x', 8));
    expect(await fail(await restarted(store, NOW + 10 * 60_000 - 1), 'a', ['login|x'], NOW + 10 * 60_000 - 1)).toBe(0);
    expect(await fail(await restarted(store, NOW + 10 * 60_000), 'a', ['login|x'], NOW + 10 * 60_000)).toBe(1);
  });

  it('a success clears the account and not the address, also after a restart', async () => {
    const store = new FakeStore();
    const first = await restarted(store);
    await fail(first, 'a', repeat('login|owner', 7));
    await (await first.begin('a', 'login|owner', NOW)).succeeded();
    const second = await restarted(store);
    // The account starts again, but its 7 failures still count for the address.
    expect(await fail(second, 'a', many('u', 100))).toBe(23);
    expect(await fail(await restarted(store), 'b', repeat('login|owner', 20))).toBe(8);
  });

  it('a cancelled attempt leaves nothing behind', async () => {
    const store = new FakeStore();
    await (await (await restarted(store)).begin('a', 'register', NOW)).cancelled();
    expect(store.rows).toEqual([]);
  });

  it('the attempt is stored before the caller may check the secret', async () => {
    const store = new FakeStore();
    store.delayMs = 5;
    await (await restarted(store)).begin('a', 'login|x', NOW);
    expect(store.rows).toHaveLength(1);
  });

  it('a slow store does not let a simultaneous burst through', async () => {
    const store = new FakeStore();
    store.delayMs = 20;
    const throttle = await restarted(store);
    const results = await Promise.all(Array.from({ length: 60 }, () => status(Promise.resolve(throttle.begin('a', 'login|x', NOW)))));
    expect(results.filter((s) => s === 200)).toHaveLength(8);
    expect(results.filter((s) => s === 429)).toHaveLength(52);
    // Refused requests write nothing: the table cannot be flooded.
    expect(store.rows).toHaveLength(8);
  });

  it('fails closed: if the attempt cannot be stored the secret is not checked and nothing stays counted', async () => {
    const store = new FakeStore();
    const throttle = await restarted(store);
    store.failAdd = true;
    for (let i = 0; i < 20; i++) expect(await status(Promise.resolve(throttle.begin('a', 'login|x', NOW)))).toBe(500);
    store.failAdd = false;
    expect(await fail(throttle, 'a', repeat('login|x', 20))).toBe(8);
  });

  it('a failure to clean up never breaks a successful sign-in', async () => {
    const store = new FakeStore();
    const attempt = await (await restarted(store)).begin('a', 'login|x', NOW);
    store.failRemove = true;
    await expect(Promise.resolve(attempt.succeeded())).resolves.toBeUndefined();
  });

  it('stores no address and no e-mail in readable form', async () => {
    const store = new FakeStore();
    await (await restarted(store)).begin('192.168.1.50', 'login|pessoa@exemplo.invalid', NOW);
    const stored = JSON.stringify(store.rows);
    expect(stored).not.toContain('192.168.1.50');
    expect(stored).not.toContain('pessoa');
    expect(store.rows[0]?.addressKey).toMatch(/^[0-9a-f]{64}$/);
    expect(store.rows[0]?.accountKey).toMatch(/^[0-9a-f]{64}$/);
  });
});
