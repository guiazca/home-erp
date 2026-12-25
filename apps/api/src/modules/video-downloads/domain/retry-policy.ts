/**
 * Retry rules for a download job. Pure: no timers, no I/O.
 * Attempts are 1-based: attempt 1 is the first try, so a failure after it asks for attempt 2's delay.
 * Only transient failures are retried; permanent ones and cancellation never are.
 */

export type RetryPolicy = {
  /** Total tries allowed, including the first one. */
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
};

export type FailureReason = 'network' | 'provider-unavailable' | 'invalid-source' | 'format-unavailable' | 'storage-full' | 'cancelled';

const TRANSIENT: ReadonlySet<FailureReason> = new Set(['network', 'provider-unavailable']);

/**
 * Delay in milliseconds before the retry that follows a failed `attempt`,
 * or null when no attempts remain.
 */
export function nextRetryDelayMs(attempt: number, policy: RetryPolicy): number | null {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError(`attempt must be a positive integer, got ${attempt}`);
  }
  if (attempt >= policy.maxAttempts) return null;
  const exponential = policy.baseDelayMs * 2 ** (attempt - 1);
  return Math.min(exponential, policy.maxDelayMs);
}

export function shouldRetry(reason: FailureReason, attempt: number, policy: RetryPolicy): boolean {
  if (!TRANSIENT.has(reason)) return false;
  return nextRetryDelayMs(attempt, policy) !== null;
}
