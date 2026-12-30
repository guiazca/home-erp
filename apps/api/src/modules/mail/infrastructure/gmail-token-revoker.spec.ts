import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { encryptToken } from '../../../platform/credentials/token-cipher';
import { createGmailTokenRevoker } from './gmail-token-revoker';

/** Synthetic values only: the fetch is fake and no request reaches Google. */
const KEY = randomBytes(32);

function setup(row: { refreshCipher: string } | null, status = 200) {
  const findFirst = vi.fn().mockResolvedValue(row);
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} });
    return Promise.resolve(new Response('', { status }));
  };
  const revoke = createGmailTokenRevoker({
    prisma: { mailGmailToken: { findFirst } } as never,
    tokenKey: KEY,
    fetch: fakeFetch as typeof fetch,
  });
  return { revoke, findFirst, calls };
}

describe('createGmailTokenRevoker', () => {
  it('sends the decrypted refresh token of that household account to the revoke endpoint', async () => {
    const h = setup({ refreshCipher: encryptToken('refresh-sintetico', KEY) });

    await h.revoke('casa', 'conta');

    expect(h.findFirst).toHaveBeenCalledWith({ where: { accountId: 'conta', householdId: 'casa' }, select: { refreshCipher: true } });
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]?.url).toBe('https://oauth2.googleapis.com/revoke');
    expect(h.calls[0]?.init.body).toBe('token=refresh-sintetico');
  });

  it('does nothing when the account has no stored token', async () => {
    const h = setup(null);
    await h.revoke('casa', 'conta');
    expect(h.calls).toEqual([]);
  });

  it('fails without echoing the token when Google refuses', async () => {
    const h = setup({ refreshCipher: encryptToken('refresh-sintetico', KEY) }, 400);
    await expect(h.revoke('casa', 'conta')).rejects.toThrow('Gmail revoke endpoint refused the request with status 400');
  });
});
