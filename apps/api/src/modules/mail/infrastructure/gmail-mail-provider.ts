import { GmailMetadataMappingError, mapGmailMessageMetadata, type GmailMessageResource } from '../domain/gmail-metadata-mapper';
import {
  MailProviderError,
  type MailIdPage,
  type MailMessageSender,
  type MailProvider,
  type MailProviderFailure,
  type MailTrashProvider,
} from '../domain/mail-provider';
import type { MailMessageMetadata } from '../domain/mail-classification';
import { buildPlainTextMessage } from '../domain/plain-text-message';
import { extractReadableText, type GmailPayload, type ReadableText } from '../domain/gmail-message-text';

/**
 * Gmail adapter for the mail provider port (ADR-0055, points 2 and 6). Reads message metadata with
 * the gmail.modify scope (ADR-0055, amendments of 28 and 30/12/2026: read, move to trash, and send a confirmed cancellation). The listing asks
 * Gmail for headers and part sizes only (`fields` excludes body data). The text of one message is read
 * only on demand by `readMessageText` (ADR-0055, amendment of 29/12/2026), and nothing is stored.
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
const PART_FIELDS = 'filename,body(size)';
/** Attachments sit up to a few levels deep (mixed, related, alternative). */
const DETAIL_FIELDS = `id,labelIds,internalDate,sizeEstimate,payload(headers,${PART_FIELDS},parts(${PART_FIELDS},parts(${PART_FIELDS},parts(${PART_FIELDS}))))`;
const MAX_ADDRESS = 320;
const TIMEOUT_MS = 20_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export class GmailMailProvider implements MailProvider, MailTrashProvider, MailMessageSender {
  constructor(private readonly options: GmailMailProviderOptions) {}

  /** Moves one message to the Gmail trash (`messages.trash`). Never calls `messages.delete` (ADR-0055). */
  async trashMessage(providerMessageId: string): Promise<void> {
    if (providerMessageId.length === 0) {
      throw new MailProviderError('providerMessageId must not be empty');
    }
    const url = this.url(`users/me/messages/${encodeURIComponent(providerMessageId)}/trash`);
    try {
      await this.send(url, 'POST');
    } catch (error) {
      // Already gone from the mailbox: there is nothing left to move.
      if (error instanceof MailProviderError && error.failure === 'not-found') return;
      throw error;
    }
  }

  /** Sends one message (`messages.send`). Gmail writes it from the connected address and keeps it in the sent folder. */
  async sendMessage(message: { to: string; subject: string; body: string }): Promise<void> {
    const raw = Buffer.from(buildPlainTextMessage(message), 'utf8').toString('base64url');
    await this.send(this.url('users/me/messages/send'), 'POST', { raw });
  }

  /**
   * Reads the text of one message for display, on demand (ADR-0055, reading rule). Asks Gmail for the
   * payload only. The text is returned to the caller and is never stored or logged by this adapter.
   */
  async readMessageText(providerMessageId: string): Promise<ReadableText> {
    if (providerMessageId.length === 0) {
      throw new MailProviderError('providerMessageId must not be empty');
    }
    const url = this.url(`users/me/messages/${encodeURIComponent(providerMessageId)}`);
    url.searchParams.set('format', 'full');
    url.searchParams.set('fields', 'payload');
    const resource = (await this.getJson(url)) as { payload?: GmailPayload };
    return extractReadableText(resource.payload ?? {});
  }

  /** Address of the mailbox, so the holder sees which one was connected. */
  async mailboxAddress(): Promise<string> {
    const url = this.url('users/me/profile');
    url.searchParams.set('fields', 'emailAddress');
    const profile = await this.getJson(url);
    if (!isRecord(profile) || typeof profile.emailAddress !== 'string' || profile.emailAddress.length === 0) {
      throw new MailProviderError('gmail profile response has an unexpected shape');
    }
    return profile.emailAddress.slice(0, MAX_ADDRESS);
  }

  /** Gmail leaves spam and trash out of the listing by default. */
  async listMessageIds(input: { pageToken: string | null; pageSize: number }): Promise<MailIdPage> {
    const url = this.url('users/me/messages');
    url.searchParams.set('maxResults', String(input.pageSize));
    if (input.pageToken !== null) {
      url.searchParams.set('pageToken', input.pageToken);
    }
    const list = await this.getJson(url);
    const nextPageToken = isRecord(list) && typeof list.nextPageToken === 'string' ? list.nextPageToken : null;
    return { ids: parseListIds(list), nextPageToken };
  }

  async readMessageMetadata(providerMessageId: string): Promise<MailMessageMetadata | null> {
    const url = this.url(`users/me/messages/${encodeURIComponent(providerMessageId)}`);
    url.searchParams.set('format', 'full');
    url.searchParams.set('fields', DETAIL_FIELDS);
    let resource: GmailMessageResource;
    try {
      resource = (await this.getJson(url)) as GmailMessageResource;
    } catch (error) {
      if (error instanceof MailProviderError && error.failure === 'not-found') return null;
      throw error;
    }
    // It may have been moved between the listing and this read.
    if (resource.labelIds?.some((label) => label === 'TRASH' || label === 'SPAM')) return null;
    try {
      return mapGmailMessageMetadata(resource);
    } catch (error) {
      // One malformed message must not keep every later one from being read.
      if (error instanceof GmailMetadataMappingError) return null;
      throw error;
    }
  }

  private url(path: string): URL {
    return new URL(`${this.options.baseUrl.replace(/\/$/, '')}/${path}`);
  }

  private async getJson(url: URL): Promise<unknown> {
    const response = await this.send(url, 'GET');
    try {
      return await response.json();
    } catch {
      throw new MailProviderError('gmail answered something that is not JSON');
    }
  }

  private async send(url: URL, method: 'GET' | 'POST', body?: unknown): Promise<Response> {
    const token = await this.options.accessToken();
    let response: Response;
    try {
      response = await this.options.fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Network failure or timeout: the same kind of error as a refusal, so callers answer it the same way.
      throw new MailProviderError('gmail did not answer');
    }
    if (!response.ok) {
      // Status only: the body may hold provider detail or a token echo, so it is never copied into the error.
      throw new MailProviderError(`gmail request failed with status ${response.status}`, await failureOf(response));
    }
    return response;
  }
}

/** Gmail answers 403 both when the quota is spent and when it refuses the application, so the reason decides. */
const failureOf = async (response: Response): Promise<MailProviderFailure> => {
  switch (response.status) {
    case 401:
      return 'unauthorized';
    case 404:
      return 'not-found';
    case 429:
      return 'rate-limited';
    case 403:
      return /rateLimitExceeded|RATE_LIMIT_EXCEEDED|quotaExceeded/i.test(await response.text().catch(() => ''))
        ? 'rate-limited'
        : 'refused';
    default:
      return 'failed';
  }
};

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
