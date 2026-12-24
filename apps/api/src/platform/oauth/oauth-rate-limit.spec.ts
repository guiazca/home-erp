/** Fixed-window limiter for the public OAuth endpoints (ADR-0051). */
import { describe, expect, it } from 'vitest';
import { FixedWindowLimiter } from './oauth-rate-limit';

describe('FixedWindowLimiter', () => {
  it('allows up to the maximum inside a window, then refuses with the seconds left', () => {
    let now = 0;
    const limiter = new FixedWindowLimiter(2, 60_000, () => now);
    expect(limiter.hit('1.2.3.4')).toEqual({ allowed: true });
    expect(limiter.hit('1.2.3.4')).toEqual({ allowed: true });
    expect(limiter.hit('1.2.3.4')).toEqual({ allowed: false, retryAfterSeconds: 60 });
    now = 20_000;
    expect(limiter.hit('1.2.3.4')).toEqual({ allowed: false, retryAfterSeconds: 40 });
  });

  it('starts a new window once the old one has passed', () => {
    let now = 0;
    const limiter = new FixedWindowLimiter(1, 1_000, () => now);
    limiter.hit('a');
    now = 1_000;
    expect(limiter.hit('a')).toEqual({ allowed: true });
  });

  it('counts each key on its own', () => {
    const limiter = new FixedWindowLimiter(1, 60_000, () => 0);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('b').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(false);
  });

  it('does not grow without bound: old windows are dropped', () => {
    let now = 0;
    const limiter = new FixedWindowLimiter(1, 1_000, () => now, 3);
    for (const key of ['a', 'b', 'c', 'd']) limiter.hit(key);
    now = 5_000;
    limiter.hit('e');
    expect(limiter.size()).toBeLessThanOrEqual(3);
  });
});
