/**
 * Decides what to do after a failed automatic claim attempt: retry later, stop, or ask the owner.
 *
 * Pure function only: no I/O, no timers, no network. The caller supplies the attempt number
 * and the failure category; it is responsible for scheduling and for never logging credentials.
 * Attempts are 1-based: attempt 1 is the first try that failed.
 */

export type ClaimFailure =
  | 'network'
  | 'server-error'
  | 'rate-limited'
  | 'session-expired'
  | 'human-verification-required'
  | 'offer-not-free'
  | 'unverified'
  | 'unknown';

export type ClaimRetryDecision =
  { action: 'retry'; delayMs: number } | { action: 'give-up' } | { action: 'needs-user-intervention'; reason: ClaimFailure };

export interface ClaimRetryInput {
  failure: ClaimFailure;
  attempt: number;
  maxAttempts?: number;
}

const MINUTE_MS = 60_000;
const BASE_DELAY_MS = 1 * MINUTE_MS;
const RATE_LIMIT_MIN_DELAY_MS = 15 * MINUTE_MS;
const MAX_DELAY_MS = 6 * 60 * MINUTE_MS;
const DEFAULT_MAX_ATTEMPTS = 5;

const RETRYABLE: ReadonlySet<ClaimFailure> = new Set(['network', 'server-error', 'rate-limited', 'unverified']);
const NEEDS_OWNER: ReadonlySet<ClaimFailure> = new Set(['session-expired', 'human-verification-required']);

export function decideClaimRetry(input: ClaimRetryInput): ClaimRetryDecision {
  const maxAttempts = input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;

  if (!Number.isInteger(input.attempt) || input.attempt < 1) {
    throw new RangeError(`attempt must be a positive integer, got ${input.attempt}`);
  }

  if (NEEDS_OWNER.has(input.failure)) {
    return { action: 'needs-user-intervention', reason: input.failure };
  }

  if (!RETRYABLE.has(input.failure)) {
    return { action: 'give-up' };
  }

  if (input.attempt >= maxAttempts) {
    return { action: 'give-up' };
  }

  const exponential = BASE_DELAY_MS * 2 ** (input.attempt - 1);
  const floor = input.failure === 'rate-limited' ? RATE_LIMIT_MIN_DELAY_MS : BASE_DELAY_MS;
  const delayMs = Math.min(Math.max(exponential, floor), MAX_DELAY_MS);

  return { action: 'retry', delayMs };
}
