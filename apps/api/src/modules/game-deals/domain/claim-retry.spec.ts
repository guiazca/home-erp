import { describe, expect, it } from 'vitest';

import { decideClaimRetry, type ClaimFailure } from './claim-retry';

const MINUTE_MS = 60_000;

describe('decideClaimRetry', () => {
  it('retries an unverified claim, because the library may lag behind the supplier', () => {
    expect(decideClaimRetry({ failure: 'unverified', attempt: 1 })).toEqual({ action: 'retry', delayMs: 1 * MINUTE_MS });
  });

  it('retries transient network failures with exponential backoff', () => {
    expect(decideClaimRetry({ failure: 'network', attempt: 1 })).toEqual({
      action: 'retry',
      delayMs: 1 * MINUTE_MS,
    });
    expect(decideClaimRetry({ failure: 'network', attempt: 2 })).toEqual({
      action: 'retry',
      delayMs: 2 * MINUTE_MS,
    });
    expect(decideClaimRetry({ failure: 'network', attempt: 3 })).toEqual({
      action: 'retry',
      delayMs: 4 * MINUTE_MS,
    });
  });

  it('honours rate limiting by never retrying sooner than the minimum delay', () => {
    const decision = decideClaimRetry({ failure: 'rate-limited', attempt: 1 });

    expect(decision.action).toBe('retry');
    if (decision.action === 'retry') {
      expect(decision.delayMs).toBeGreaterThanOrEqual(15 * MINUTE_MS);
    }
  });

  it('caps the backoff delay', () => {
    const decision = decideClaimRetry({ failure: 'server-error', attempt: 20, maxAttempts: 50 });

    expect(decision.action).toBe('retry');
    if (decision.action === 'retry') {
      expect(decision.delayMs).toBe(6 * 60 * MINUTE_MS);
    }
  });

  it('gives up once the maximum number of attempts is reached', () => {
    expect(decideClaimRetry({ failure: 'network', attempt: 5, maxAttempts: 5 })).toEqual({ action: 'give-up' });
  });

  it('asks the owner to intervene when the session has expired, without retrying', () => {
    expect(decideClaimRetry({ failure: 'session-expired', attempt: 1 })).toEqual({
      action: 'needs-user-intervention',
      reason: 'session-expired',
    });
  });

  it('asks the owner to intervene when a human step such as MFA or CAPTCHA is required', () => {
    for (const failure of ['human-verification-required'] as ClaimFailure[]) {
      expect(decideClaimRetry({ failure, attempt: 1 })).toEqual({
        action: 'needs-user-intervention',
        reason: failure,
      });
    }
  });

  it('never retries a permanent refusal such as an offer that is no longer free', () => {
    expect(decideClaimRetry({ failure: 'offer-not-free', attempt: 1 })).toEqual({ action: 'give-up' });
    expect(decideClaimRetry({ failure: 'unknown', attempt: 1 })).toEqual({ action: 'give-up' });
  });

  it('rejects attempt numbers below one', () => {
    expect(() => decideClaimRetry({ failure: 'network', attempt: 0 })).toThrow(RangeError);
  });
});
