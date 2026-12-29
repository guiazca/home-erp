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
