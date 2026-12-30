import { describe, expect, it, vi } from 'vitest';
import { MailProviderError } from '../domain/mail-provider';
import { GmailMailProvider, type FetchLike } from './gmail-mail-provider';

/** Synthetic Gmail responses only. No network: the fetch is a fake (ADR-0055, points 2 and 6). */
const ACCESS = 'token-sintetico-0123456789';

const resource = (id: string) => ({
  id,
  internalDate: '1763596800000',
  sizeEstimate: 2048,
  payload: {
    headers: [
      { name: 'From', value: 'Loja Sintetica <loja@example.test>' },
      { name: 'Subject', value: 'Assunto sintetico' },
    ],
    parts: [{ filename: 'anexo-sintetico.pdf', body: { size: 3_000_000 } }],
  },
});

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fakeFetch = (handler: (url: URL, init: RequestInit | undefined) => Response) => {
  const fetch = vi.fn((input: string | URL, init?: RequestInit) => Promise.resolve(handler(new URL(String(input)), init)));
  return { fetch: fetch as unknown as FetchLike, mock: fetch };
};

const providerWith = (fetch: FetchLike) =>
  new GmailMailProvider({ fetch, accessToken: () => Promise.resolve(ACCESS), baseUrl: 'https://gmail.example.test/gmail/v1' });

describe('GmailMailProvider reads the mailbox (ADR-0055, points 2 and 6)', () => {
  it('lists the ids of one page with the bearer token, the page size and the page token', async () => {
    const { fetch, mock } = fakeFetch(() => json({ messages: [{ id: 'm1' }, { id: 'm2' }], nextPageToken: 'p2' }));

    const page = await providerWith(fetch).listMessageIds({ pageToken: 'p1', pageSize: 50 });

    expect(page).toEqual({ ids: ['m1', 'm2'], nextPageToken: 'p2' });
    const [url, init] = mock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.searchParams.get('maxResults')).toBe('50');
    expect(url.searchParams.get('pageToken')).toBe('p1');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${ACCESS}`);
  });

  it('returns an empty page for an empty mailbox', async () => {
    const { fetch } = fakeFetch(() => json({ resultSizeEstimate: 0 }));

    await expect(providerWith(fetch).listMessageIds({ pageToken: null, pageSize: 10 })).resolves.toEqual({ ids: [], nextPageToken: null });
  });

  it('rejects a list response that does not have the expected shape', async () => {
    const { fetch } = fakeFetch(() => json({ messages: [{ notAnId: true }] }));

    await expect(providerWith(fetch).listMessageIds({ pageToken: null, pageSize: 10 })).rejects.toThrow(MailProviderError);
  });

  it('reads the address of the mailbox', async () => {
    const { fetch, mock } = fakeFetch(() => json({ emailAddress: 'pessoa@example.test' }));

    await expect(providerWith(fetch).mailboxAddress()).resolves.toBe('pessoa@example.test');
    expect((mock.mock.calls[0] as unknown as [URL])[0].pathname).toMatch(/\/users\/me\/profile$/);
  });

  it('maps one message, asking for headers and part sizes only, never for bodies', async () => {
    const { fetch, mock } = fakeFetch(() => json(resource('m1')));

    await expect(providerWith(fetch).readMessageMetadata('m1')).resolves.toMatchObject({
      providerMessageId: 'm1',
      sender: 'loja@example.test',
      subject: 'Assunto sintetico',
      attachmentBytes: 3_000_000,
    });

    const url = (mock.mock.calls[0] as unknown as [URL])[0];
    expect(url.searchParams.get('format')).toBe('full');
    expect(url.searchParams.get('fields')).toContain('parts');
    expect(url.searchParams.get('fields')).not.toMatch(/data/);
  });

  it.each([
    ['deleted since the listing', () => new Response('{}', { status: 404 })],
    ['moved to the trash since the listing', () => json({ ...resource('m1'), labelIds: ['TRASH'] })],
    ['malformed', () => json({ id: 'm1', internalDate: 'ontem', sizeEstimate: 1 })],
  ])('gives nothing for a message %s, so the others are still read', async (_label, answer) => {
    await expect(providerWith(fakeFetch(answer).fetch).readMessageMetadata('m1')).resolves.toBeNull();
  });

  it.each([
    [401, 'segredo-sintetico', 'unauthorized'],
    [403, '{"error":{"status":"PERMISSION_DENIED","message":"segredo-sintetico"}}', 'refused'],
    [403, '{"error":{"errors":[{"reason":"rateLimitExceeded"}],"message":"segredo-sintetico"}}', 'rate-limited'],
    [429, 'segredo-sintetico', 'rate-limited'],
    [500, 'segredo-sintetico', 'failed'],
  ])('classifies a %i answer and never echoes its body (%s)', async (status, body, failure) => {
    const { fetch } = fakeFetch(() => new Response(body, { status }));

    const error = await providerWith(fetch)
      .listMessageIds({ pageToken: null, pageSize: 10 })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailProviderError);
    expect(error).toMatchObject({ failure, message: `gmail request failed with status ${status}` });
  });
});

describe('GmailMailProvider.trashMessage (ADR-0055, emenda 28/12/2026: messages.trash only)', () => {
  it('posts to the trash endpoint with the bearer token and no body', async () => {
    const { fetch, mock } = fakeFetch(() => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));

    await providerWith(fetch).trashMessage('m1');

    const [url, init] = mock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.pathname.endsWith('/users/me/messages/m1/trash')).toBe(true);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${ACCESS}`);
  });

  it('never issues a permanent delete request', async () => {
    const { fetch, mock } = fakeFetch(() => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));

    await providerWith(fetch).trashMessage('m1');

    for (const call of mock.mock.calls as unknown as [URL, RequestInit | undefined][]) {
      expect(call[1]?.method).not.toBe('DELETE');
      expect(call[0].pathname.endsWith('/delete')).toBe(false);
    }
  });

  it('takes a message that no longer exists as moved', async () => {
    const { fetch } = fakeFetch(() => new Response('{}', { status: 404 }));

    await expect(providerWith(fetch).trashMessage('m1')).resolves.toBeUndefined();
  });

  it('rejects an empty message id before calling the provider', async () => {
    const { fetch, mock } = fakeFetch(() => new Response('{}', { status: 200 }));

    await expect(providerWith(fetch).trashMessage('')).rejects.toThrow(MailProviderError);
    expect(mock).not.toHaveBeenCalled();
  });

  it('reports only the status when the provider refuses, never the body', async () => {
    const { fetch } = fakeFetch(() => new Response('token-echo-secreto', { status: 403 }));

    const error = await providerWith(fetch)
      .trashMessage('m1')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailProviderError);
    expect((error as Error).message).toBe('gmail request failed with status 403');
    expect((error as Error).message).not.toContain('token-echo-secreto');
  });
});

describe('GmailMailProvider.readMessageText (ADR-0055, reading on demand)', () => {
  it('reads the message payload with its body for display, and never with the metadata fields', async () => {
    const plainBody = Buffer.from('Corpo sintetico de teste', 'utf8').toString('base64url');
    const { fetch, mock } = fakeFetch(() => json({ id: 'm9', payload: { mimeType: 'text/plain', body: { data: plainBody } } }));

    const result = await providerWith(fetch).readMessageText('m9');

    expect(result).toEqual({ text: 'Corpo sintetico de teste', truncated: false });
    const url = (mock.mock.calls[0] as unknown as [URL])[0];
    expect(url.pathname.endsWith('/users/me/messages/m9')).toBe(true);
    expect(url.searchParams.get('format')).toBe('full');
    expect(url.searchParams.get('fields')).toBe('payload');
  });

  it('refuses an empty id before any request', async () => {
    const { fetch, mock } = fakeFetch(() => json({}));
    await expect(providerWith(fetch).readMessageText('')).rejects.toBeInstanceOf(MailProviderError);
    expect(mock).not.toHaveBeenCalled();
  });
});

describe('GmailMailProvider when Gmail does not answer', () => {
  const provider = (fetchImpl: typeof fetch) =>
    new GmailMailProvider({ fetch: fetchImpl, accessToken: () => Promise.resolve('token'), baseUrl: 'https://gmail.test/v1' });

  it('reports a network failure as a provider failure', async () => {
    const down = provider(() => Promise.reject(new TypeError('fetch failed')));
    await expect(down.readMessageText('abc')).rejects.toBeInstanceOf(MailProviderError);
    await expect(down.trashMessage('abc')).rejects.toBeInstanceOf(MailProviderError);
  });

  it('reports an answer that is not JSON as a provider failure', async () => {
    const odd = provider(() => Promise.resolve(new Response('<html>', { status: 200 })));
    await expect(odd.mailboxAddress()).rejects.toBeInstanceOf(MailProviderError);
  });
});
