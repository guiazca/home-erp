import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, retryDelayMs } from './retry-policy';

describe('retryDelayMs', () => {
  it('doubles the wait after each failed attempt, starting at one minute', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(3)).toBe(240_000);
  });

  it('never waits more than an hour', () => {
    expect(retryDelayMs(10)).toBe(60 * 60_000);
  });

  it('gives up after a fixed number of attempts', () => {
    expect(MAX_ATTEMPTS).toBe(5);
  });
});
