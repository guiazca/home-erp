export const MAX_ATTEMPTS = 5;
const BASE_MS = 60_000;
const CAP_MS = 60 * 60_000;

/** Wait before the next try, after the given failed attempt (1-based). Doubles, capped at one hour. */
export function retryDelayMs(failedAttempt: number): number {
  return Math.min(BASE_MS * 2 ** (failedAttempt - 1), CAP_MS);
}
