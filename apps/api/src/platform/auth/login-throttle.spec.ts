import { describe, expect, it } from 'vitest';
import { LoginThrottle } from './login-throttle';

describe('LoginThrottle', () => {
  it('blocks after the maximum failures and releases when the window passes', () => {
    const t = new LoginThrottle(3, 60_000);
    for (let i = 0; i < 2; i++) t.recordFailure('ip|a', 1000 + i);
    expect(t.blockedFor('ip|a', 1500)).toBe(0);
    t.recordFailure('ip|a', 1002);
    expect(t.blockedFor('ip|a', 2000)).toBeGreaterThan(0);
    expect(t.blockedFor('ip|a', 1000 + 60_001)).toBe(0);
  });

  it('is per key: another IP is not locked out', () => {
    const t = new LoginThrottle(2, 60_000);
    t.recordFailure('1.1.1.1|a', 1);
    t.recordFailure('1.1.1.1|a', 2);
    expect(t.blockedFor('1.1.1.1|a', 3)).toBeGreaterThan(0);
    expect(t.blockedFor('2.2.2.2|a', 3)).toBe(0);
  });

  it('clears on success and bounds memory', () => {
    const t = new LoginThrottle(1, 60_000, 2);
    t.recordFailure('a', 1);
    t.clear('a');
    expect(t.blockedFor('a', 2)).toBe(0);
    t.recordFailure('x', 1);
    t.recordFailure('y', 1);
    t.recordFailure('z', 1);
    expect(t.blockedFor('x', 2)).toBe(0);
  });

  it('counts each attempt it lets through, and trying while blocked does not make the wait longer', () => {
    const t = new LoginThrottle(3, 60_000);
    expect([t.attempt('ip|a', 0), t.attempt('ip|a', 10_000), t.attempt('ip|a', 20_000)]).toEqual([0, 0, 0]);
    // Blocked until the first attempt is one window old: 60 s after it.
    expect(t.attempt('ip|a', 30_000)).toBe(30);
    expect(t.attempt('ip|a', 59_000)).toBe(1);
    expect(t.attempt('ip|a', 60_000)).toBe(0);
    // That one counted again: the next free moment is when the second attempt expires.
    expect(t.attempt('ip|a', 60_001)).toBe(10);
  });

  it('a released attempt gives the place back, and releasing an unknown key does nothing', () => {
    const t = new LoginThrottle(1, 60_000);
    t.release('ip|a');
    expect(t.attempt('ip|a', 0)).toBe(0);
    t.release('ip|a');
    expect(t.attempt('ip|a', 1)).toBe(0);
    expect(t.attempt('ip|a', 2)).toBeGreaterThan(0);
  });

  it('when memory is full, forgets the key whose failures already expired, not the one near its limit', () => {
    const t = new LoginThrottle(3, 60_000, 2);
    for (const at of [0, 1, 2]) t.recordFailure('expired', at);
    for (const at of [70_000, 70_001]) t.recordFailure('close', at);
    t.recordFailure('new', 70_002);
    t.recordFailure('close', 70_003);
    expect(t.blockedFor('close', 70_004)).toBeGreaterThan(0);
    expect(t.size).toBe(2);
  });
});
