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
});
