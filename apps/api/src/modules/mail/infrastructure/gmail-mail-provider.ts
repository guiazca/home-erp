import { mapGmailMessageMetadata, type GmailMessageResource } from '../domain/gmail-metadata-mapper';
import { MailProviderError, type MailProvider, type MailProviderPage } from '../domain/mail-provider';
import type { MailMessageMetadata } from '../domain/mail-classification';

/**
 * Gmail adapter for the mail provider port (ADR-0055, points 2 and 6). Reads message metadata with
 * the gmail.readonly scope, which ADR-0055 proposes (amendment of 26/12/2026, not yet accepted). The request asks Gmail for headers and part
 * sizes only (`fields` excludes body data), so message bodies never reach this process.
 * The HTTP client and the access token are injected: no credentials live in this file, and tests
 * use a fake fetch.
 */

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface GmailMailProviderOptions {
  fetch: FetchLike;
  /** Returns a valid access token for the account. Refresh is the caller's concern. */
  accessToken: () => Promise<string>;
  /** API base, for example https://gmail.googleapis.com/gmail/v1 . Injected so tests never reach the network. */
  baseUrl: string;
}

/** Only the fields the mapper needs. Body data is excluded on purpose. */
const DETAIL_FIELDS = 'id,internalDate,sizeEstimate,payload(headers,parts(filename,body(size)))';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export class GmailMailProvider implements MailProvider {
  constructor(private readonly options: GmailMailProviderOptions) {}

  async listMessageMetadata(input: { pageToken: string | null; pageSize: number }): Promise<MailProviderPage> {
    const listUrl = this.url('users/me/messages');
    listUrl.searchParams.set('maxResults', String(input.pageSize));
    if (input.pageToken !== null) {
      listUrl.searchParams.set('pageToken', input.pageToken);
    }
    const list = await this.getJson(listUrl);

    const ids = parseListIds(list);
    const messages: MailMessageMetadata[] = [];
    for (const id of ids) {
      const detailUrl = this.url(`users/me/messages/${encodeURIComponent(id)}`);
      detailUrl.searchParams.set('format', 'full');
      detailUrl.searchParams.set('fields', DETAIL_FIELDS);
      const resource = (await this.getJson(detailUrl)) as GmailMessageResource;
      messages.push(mapGmailMessageMetadata(resource));
    }

    const nextPageToken = isRecord(list) && typeof list.nextPageToken === 'string' ? list.nextPageToken : null;
    return { messages, nextPageToken };
  }

  private url(path: string): URL {
    return new URL(`${this.options.baseUrl.replace(/\/$/, '')}/${path}`);
  }

  private async getJson(url: URL): Promise<unknown> {
    const token = await this.options.accessToken();
    const response = await this.options.fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (!response.ok) {
      // Status only: the body may hold provider detail or a token echo, so it is never copied into the error.
      throw new MailProviderError(`gmail request failed with status ${response.status}`);
    }
    return response.json();
  }
}

/** Reads the message ids of one list page. A missing `messages` field means an empty page. */
const parseListIds = (list: unknown): string[] => {
  if (!isRecord(list)) {
    throw new MailProviderError('gmail list response has an unexpected shape');
  }
  if (list.messages === undefined) {
    return [];
  }
  if (!Array.isArray(list.messages)) {
    throw new MailProviderError('gmail list response has an unexpected shape');
  }
  return list.messages.map((item) => {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id.length === 0) {
      throw new MailProviderError('gmail list response has an unexpected shape');
    }
    return item.id;
  });
};
