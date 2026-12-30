import { describe, expect, it, vi } from 'vitest';
import { encryptToken } from '../../../platform/credentials/token-cipher';
import { GmailClient } from './gmail-client';

/** Synthetic identifiers and a fake HTTP client only (ADR-0055, point 6). No Google endpoint is reached. */
const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_A = '33333333-3333-4333-8333-333333333333';
const KEY = Buffer.alloc(32, 7);
const CONFIG = { clientId: 'cliente-sintetico', clientSecret: 'falso', redirectUri: 'https://erp.example.test/cb', tokenKey: KEY };
const gmailAccount = { id: ACCOUNT_A, householdId: HOUSE_A, provider: 'GMAIL' as const };

const setup = (config: typeof CONFIG | null) => {
  const load = vi.fn().mockResolvedValue({
    accessCipher: encryptToken('fake-access-token', KEY),
    refreshCipher: encryptToken('fake-refresh-token', KEY),
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  const fetch = vi.fn((_input: string | URL | Request, _init?: RequestInit) => Promise.resolve(Response.json({ messages: [] })));
  return { client: new GmailClient(config, { load, save: vi.fn() }, fetch), load, fetch };
};

describe('GmailClient (ADR-0055, points 2 and 3)', () => {
  it('gives no adapter without the Gmail settings, nor for another mail provider', () => {
    expect(setup(null).client.configured).toBe(false);
    expect(setup(null).client.providerFor(gmailAccount)).toBeNull();
    expect(setup(CONFIG).client.providerFor({ ...gmailAccount, provider: 'OUTLOOK' })).toBeNull();
  });

  it('reads the mailbox with the access token of the account in its household', async () => {
    const { client, load, fetch } = setup(CONFIG);

    await client.providerFor(gmailAccount)?.listMessageIds({ pageToken: null, pageSize: 100 });

    expect(load).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A);
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer fake-access-token' });
  });
});
