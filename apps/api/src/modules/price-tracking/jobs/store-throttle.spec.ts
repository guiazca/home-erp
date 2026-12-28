import { describe, expect, it } from 'vitest';
import { STORE_INTERVAL_MS, StoreThrottle } from './store-throttle';

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 28, 10, 0, seconds));

describe('StoreThrottle (ADR-0053: frequency limit per domain)', () => {
  it('allows one read per store per minute', () => {
    const throttle = new StoreThrottle();

    expect(throttle.tryAcquire('https://shop.example.eu/a', at(0))).toEqual({ ok: true });
    expect(throttle.tryAcquire('https://shop.example.eu/b', at(30))).toEqual({ ok: false, retryAt: at(60) });
    expect(throttle.tryAcquire('https://shop.example.eu/b', at(60))).toEqual({ ok: true });
    expect(STORE_INTERVAL_MS).toBe(60_000);
  });

  it('keeps stores apart and treats www as the same store', () => {
    const throttle = new StoreThrottle();
    throttle.tryAcquire('https://shop.example.eu/a', at(0));

    expect(throttle.tryAcquire('https://other.example.eu/a', at(1))).toEqual({ ok: true });
    expect(throttle.tryAcquire('https://www.shop.example.eu/a', at(1))).toEqual({ ok: false, retryAt: at(60) });
  });
});
