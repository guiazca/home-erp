import { describe, expect, it } from 'vitest';
import { nextRetryDelayMs, shouldRetry } from './retry-policy';

const policy = { maxAttempts: 4, baseDelayMs: 1_000, maxDelayMs: 5_000 };

describe('download retry policy', () => {
  it('doubles the delay after each failed attempt', () => {
    expect(nextRetryDelayMs(1, policy)).toBe(1_000);
    expect(nextRetryDelayMs(2, policy)).toBe(2_000);
    expect(nextRetryDelayMs(3, policy)).toBe(4_000);
  });

  it('caps the delay at the configured maximum', () => {
    const longer = { ...policy, maxAttempts: 10 };
    expect(nextRetryDelayMs(6, longer)).toBe(5_000);
  });

  it('returns null once the attempt budget is exhausted', () => {
    expect(nextRetryDelayMs(4, policy)).toBeNull();
    expect(nextRetryDelayMs(5, policy)).toBeNull();
  });

  it('rejects attempt numbers below one', () => {
    expect(() => nextRetryDelayMs(0, policy)).toThrow(RangeError);
  });

  it('retries only transient failures', () => {
    expect(shouldRetry('network', 1, policy)).toBe(true);
    expect(shouldRetry('provider-unavailable', 1, policy)).toBe(true);
  });

  it('never retries permanent failures or cancellation', () => {
    expect(shouldRetry('invalid-source', 1, policy)).toBe(false);
    expect(shouldRetry('format-unavailable', 1, policy)).toBe(false);
    expect(shouldRetry('storage-full', 1, policy)).toBe(false);
    expect(shouldRetry('cancelled', 1, policy)).toBe(false);
  });

  it('stops retrying transient failures when the budget is spent', () => {
    expect(shouldRetry('network', 4, policy)).toBe(false);
  });
});
