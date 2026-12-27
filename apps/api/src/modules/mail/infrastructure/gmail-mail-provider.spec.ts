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

describe('GmailMailProvider.listMessageMetadata (ADR-0055, points 2 and 6)', () => {
  it('lists one page, reads each message and maps it to metadata', async () => {
    const { fetch } = fakeFetch((url) => {
      if (url.pathname.endsWith('/users/me/messages')) return json({ messages: [{ id: 'm1' }, { id: 'm2' }] });
      return json(resource(url.pathname.split('/').pop() ?? ''));
    });

    const page = await providerWith(fetch).listMessageMetadata({ pageToken: null, pageSize: 2 });

    expect(page.nextPageToken).toBeNull();
    expect(page.messages.map((m) => m.providerMessageId)).toEqual(['m1', 'm2']);
    expect(page.messages[0]).toMatchObject({
      sender: 'loja@example.test',
      subject: 'Assunto sintetico',
      hasAttachments: true,
      attachmentBytes: 3_000_000,
    });
  });

  it('sends the bearer token and the page size, and returns the next page token', async () => {
    const { fetch, mock } = fakeFetch((url) => {
      if (url.pathname.endsWith('/users/me/messages')) return json({ messages: [{ id: 'm1' }], nextPageToken: 'p2' });
      return json(resource('m1'));
    });

    const page = await providerWith(fetch).listMessageMetadata({ pageToken: 'p1', pageSize: 50 });

    expect(page.nextPageToken).toBe('p2');
    const listCall = mock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(listCall[0].searchParams.get('maxResults')).toBe('50');
    expect(listCall[0].searchParams.get('pageToken')).toBe('p1');
    expect((listCall[1].headers as Record<string, string>).Authorization).toBe(`Bearer ${ACCESS}`);
  });

  it('asks Gmail for headers and part sizes only, never for message bodies', async () => {
    const { fetch, mock } = fakeFetch((url) => {
      if (url.pathname.endsWith('/users/me/messages')) return json({ messages: [{ id: 'm1' }] });
      return json(resource('m1'));
    });

    await providerWith(fetch).listMessageMetadata({ pageToken: null, pageSize: 10 });

    const detailUrl = (mock.mock.calls[1] as unknown as [URL])[0];
    expect(detailUrl.searchParams.get('format')).toBe('full');
    const fields = detailUrl.searchParams.get('fields') ?? '';
    expect(fields).toContain('parts');
    expect(fields).not.toMatch(/data/);
    expect(detailUrl.searchParams.get('format')).not.toBe('raw');
  });

  it('returns an empty page for an empty mailbox', async () => {
    const { fetch } = fakeFetch(() => json({ resultSizeEstimate: 0 }));

    const page = await providerWith(fetch).listMessageMetadata({ pageToken: null, pageSize: 10 });

    expect(page).toEqual({ messages: [], nextPageToken: null });
  });

  it('fails with a status-only error and never echoes the provider response body', async () => {
    const { fetch } = fakeFetch(() => new Response('segredo-sintetico-do-fornecedor', { status: 401 }));

    const failure = providerWith(fetch).listMessageMetadata({ pageToken: null, pageSize: 10 });

    await expect(failure).rejects.toThrow(MailProviderError);
    await expect(failure).rejects.toThrow('gmail request failed with status 401');
    await expect(failure).rejects.not.toThrow(/segredo-sintetico/);
  });

  it('rejects a list response that does not have the expected shape', async () => {
    const { fetch } = fakeFetch(() => json({ messages: [{ notAnId: true }] }));

    await expect(providerWith(fetch).listMessageMetadata({ pageToken: null, pageSize: 10 })).rejects.toThrow(MailProviderError);
  });

  it('rejects a message resource that the mapper cannot read', async () => {
    const { fetch } = fakeFetch((url) => {
      if (url.pathname.endsWith('/users/me/messages')) return json({ messages: [{ id: 'm1' }] });
      return json({ id: 'm1', internalDate: 'ontem', sizeEstimate: 1 });
    });

    await expect(providerWith(fetch).listMessageMetadata({ pageToken: null, pageSize: 10 })).rejects.toThrow();
  });
});
