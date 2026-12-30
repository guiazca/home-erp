import { describe, expect, it, vi } from 'vitest';
import { createHttpsUnsubscribeRequester } from './https-unsubscribe-requester';

/** Synthetic link only. No real sender is contacted: name resolution and the request are fakes. */
const LINK = 'https://shop.test/unsubscribe?token=synthetic-token';

const fakes = (addresses: string[] = ['93.184.216.34']) => ({
  timeoutMs: 5000,
  resolve: vi.fn().mockResolvedValue(addresses),
  send: vi.fn().mockResolvedValue(200),
});

describe('createHttpsUnsubscribeRequester', () => {
  it('sends the one-click POST of RFC 8058 to the addresses that were checked', async () => {
    const deps = fakes();
    await expect(createHttpsUnsubscribeRequester(deps).request(LINK)).resolves.toEqual({ status: 200 });

    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.send.mock.calls[0]![0]).toMatchObject({
      body: 'List-Unsubscribe=One-Click',
      contentType: 'application/x-www-form-urlencoded',
      addresses: ['93.184.216.34'],
    });
  });

  it.each(['127.0.0.1', '10.0.0.5', '192.168.1.10', '169.254.169.254', '::1', 'fd00::1'])(
    'sends nothing when the name points to %s',
    async (address) => {
      const deps = fakes(['93.184.216.34', address]);
      await expect(createHttpsUnsubscribeRequester(deps).request(LINK)).rejects.toThrow();
      expect(deps.send).not.toHaveBeenCalled();
    },
  );

  it('refuses anything that is not https', async () => {
    const deps = fakes();
    await expect(createHttpsUnsubscribeRequester(deps).request('http://shop.test/unsubscribe')).rejects.toThrow();
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('does not put the link in the error it throws', async () => {
    const deps = { ...fakes(), send: vi.fn().mockRejectedValue(new Error(`connect failed for ${LINK}`)) };
    const error = await createHttpsUnsubscribeRequester(deps)
      .request(LINK)
      .catch((caught: unknown) => caught);
    expect(String((error as Error).message)).not.toContain('synthetic-token');
  });
});
