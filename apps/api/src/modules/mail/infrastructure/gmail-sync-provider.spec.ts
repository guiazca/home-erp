import { describe, expect, it, vi } from 'vitest';
import type { SyncAccount } from '../application/mail-sync';
import type { GmailAccessTokenService } from '../application/gmail-access-token.service';
import { gmailProviderFor } from './gmail-sync-provider';

/** Synthetic identifiers and a fake HTTP client only (ADR-0055, point 6). No Google endpoint is reached. */
const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_A = '33333333-3333-4333-8333-333333333333';
const BASE_URL = 'https://gmail.example.test/gmail/v1';

const gmailAccount: SyncAccount = { id: ACCOUNT_A, householdId: HOUSE_A, status: 'CONNECTED', provider: 'GMAIL' };
const outlookAccount: SyncAccount = { ...gmailAccount, provider: 'OUTLOOK' };

const jsonResponse = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });

const setup = () => {
  const accessTokenFor = vi.fn().mockResolvedValue('fake-access-token');
  const tokens = { accessTokenFor } as unknown as Pick<GmailAccessTokenService, 'accessTokenFor'>;
  const fetch = vi.fn((_input: string | URL, _init?: RequestInit) => Promise.resolve(jsonResponse({ messages: [] })));
  const providerFor = gmailProviderFor({ tokens, fetch, baseUrl: BASE_URL });
  return { providerFor, accessTokenFor, fetch };
};

describe('gmailProviderFor (ADR-0055, points 2 and 3)', () => {
  it('returns no provider for an account of another mail provider', () => {
    const { providerFor, fetch } = setup();

    expect(providerFor(outlookAccount)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads the Gmail mailbox with the access token of the account in its household', async () => {
    const { providerFor, accessTokenFor, fetch } = setup();

    const provider = providerFor(gmailAccount);
    expect(provider).not.toBeNull();
    await provider?.listMessageMetadata({ pageToken: null, pageSize: 100 });

    expect(accessTokenFor).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [, init] = fetch.mock.calls[0] ?? [];
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer fake-access-token' });
  });
});
