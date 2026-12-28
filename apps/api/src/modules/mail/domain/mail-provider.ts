import type { MailMessageMetadata } from './mail-classification';

/**
 * Provider-neutral port for reading message metadata (ADR-0055, point 2). Pure: it holds no HTTP
 * client, no credentials and no persistence. A concrete adapter (Gmail first, Outlook later)
 * implements `listMessageMetadata`. Running this collection from a background job is a later step:
 * ADR-0055, point 6, forbids synchronisation before the outbox (ADR-0011) exists.
 */

export const MAX_PAGE_SIZE = 500;

export interface MailProviderPage {
  messages: MailMessageMetadata[];
  nextPageToken: string | null;
}

export interface MailProvider {
  listMessageMetadata(input: { pageToken: string | null; pageSize: number }): Promise<MailProviderPage>;
}

export interface CollectOptions {
  /** Upper bound on the number of distinct messages returned. */
  maxMessages: number;
  /** Requested size of each provider page, between 1 and MAX_PAGE_SIZE. */
  pageSize: number;
}

export class MailProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailProviderError';
  }
}

const assertPositiveInteger = (value: number, name: string, max: number): void => {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new MailProviderError(`${name} must be an integer between 1 and ${max}`);
  }
};

/**
 * Collects metadata page by page until the provider has no more pages or `maxMessages` distinct
 * messages are gathered. Repeated message ids keep their first occurrence. A repeated page token is
 * treated as a provider fault, so the loop cannot run forever. Provider errors are not swallowed.
 */
export const collectMessageMetadata = async (provider: MailProvider, options: CollectOptions): Promise<MailMessageMetadata[]> => {
  assertPositiveInteger(options.maxMessages, 'maxMessages', Number.MAX_SAFE_INTEGER);
  assertPositiveInteger(options.pageSize, 'pageSize', MAX_PAGE_SIZE);

  const collected = new Map<string, MailMessageMetadata>();
  const seenTokens = new Set<string>();
  let pageToken: string | null = null;

  do {
    const page: MailProviderPage = await provider.listMessageMetadata({ pageToken, pageSize: options.pageSize });

    for (const message of page.messages) {
      if (!collected.has(message.providerMessageId)) {
        collected.set(message.providerMessageId, message);
      }
      if (collected.size >= options.maxMessages) {
        return [...collected.values()].slice(0, options.maxMessages);
      }
    }

    if (page.nextPageToken !== null) {
      if (seenTokens.has(page.nextPageToken)) {
        throw new MailProviderError('provider repeated a page token');
      }
      seenTokens.add(page.nextPageToken);
    }
    pageToken = page.nextPageToken;
  } while (pageToken !== null);

  return [...collected.values()];
};

/**
 * Provider port for moving one message to the provider trash (ADR-0055, emenda de 28/12/2026). There
 * is deliberately no delete method: permanent deletion is outside the approved scope.
 */
export interface MailTrashProvider {
  trashMessage(providerMessageId: string): Promise<void>;
}
