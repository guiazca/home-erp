/** At most one page per store per minute (ADR-0053: frequency limit per domain). */
export const STORE_INTERVAL_MS = 60_000;

export type ThrottleVerdict = { ok: true } | { ok: false; retryAt: Date };

/**
 * Remembers, per host, when the next read is allowed. Kept in memory: one API process reads
 * the stores, and after a restart at most one extra read per store is possible.
 */
export class StoreThrottle {
  private readonly nextAllowed = new Map<string, number>();

  tryAcquire(url: string, now: Date): ThrottleVerdict {
    const store = new URL(url).hostname.replace(/^www\./, '');
    const allowedAt = this.nextAllowed.get(store) ?? 0;
    if (now.getTime() < allowedAt) return { ok: false, retryAt: new Date(allowedAt) };
    this.nextAllowed.set(store, now.getTime() + STORE_INTERVAL_MS);
    return { ok: true };
  }
}
