/**
 * Fixed-window limiter for the public OAuth endpoints (ADR-0051). It lives in memory
 * on purpose: a self-hosted instance runs one process, and a restart only resets
 * the counters. Keys are client addresses as Express sees them (see `trust proxy`).
 */
export interface LimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

export class FixedWindowLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 10_000,
  ) {}

  hit(key: string): LimitResult {
    const now = this.now();
    const current = this.windows.get(key);
    if (!current || now - current.start >= this.windowMs) {
      this.prune(now);
      this.windows.set(key, { start: now, count: 1 });
      return { allowed: true };
    }
    if (current.count < this.max) {
      current.count += 1;
      return { allowed: true };
    }
    return { allowed: false, retryAfterSeconds: Math.ceil((current.start + this.windowMs - now) / 1000) };
  }

  size(): number {
    return this.windows.size;
  }

  private prune(now: number): void {
    if (this.windows.size < this.maxKeys) return;
    for (const [key, window] of this.windows) {
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    }
  }
}
