import { describe, expect, it, vi } from 'vitest';
import { createHttpsUnsubscribeRequester } from './https-unsubscribe-requester';

/** Synthetic link only. No real sender is contacted: fetch is replaced by a fake. */
const LINK = 'https://shop.test/unsubscribe?token=synthetic-token';

describe('createHttpsUnsubscribeRequester', () => {
  it('sends one GET to the link without following redirects, with a timeout', async () => {
    const fetchFake = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const requester = createHttpsUnsubscribeRequester({ fetch: fetchFake, timeoutMs: 5000 });

    await expect(requester.request(LINK)).resolves.toEqual({ status: 200 });

    expect(fetchFake).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFake.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(LINK);
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeDefined();
  });

  it('refuses anything that is not https without calling fetch', async () => {
    const fetchFake = vi.fn();
    const requester = createHttpsUnsubscribeRequester({ fetch: fetchFake, timeoutMs: 5000 });

    await expect(requester.request('http://shop.test/unsubscribe')).rejects.toThrow();
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it('does not put the link in the error it throws', async () => {
    const fetchFake = vi.fn().mockRejectedValue(new Error(`connect failed for ${LINK}`));
    const requester = createHttpsUnsubscribeRequester({ fetch: fetchFake, timeoutMs: 5000 });

    const error = await requester.request(LINK).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).not.toContain('synthetic-token');
  });
});
