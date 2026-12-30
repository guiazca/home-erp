import type { MailMessageMetadata } from './mail-classification';

/**
 * Provider-neutral port for reading a mailbox (ADR-0055, point 2). Pure: it holds no HTTP client, no
 * credentials and no persistence. The listing gives ids only, which is cheap; the metadata of a
 * message is read once, because it does not change.
 */

export const MAX_PAGE_SIZE = 500;

export interface MailIdPage {
  ids: string[];
  nextPageToken: string | null;
}

export interface MailProvider {
  /** Address of the mailbox, as the provider reports it. */
  mailboxAddress(): Promise<string>;
  /** Ids of the messages outside spam and trash, newest first. */
  listMessageIds(input: { pageToken: string | null; pageSize: number }): Promise<MailIdPage>;
  /** Null when the message has left the mailbox since it was listed (deleted, in the trash or in spam). */
  readMessageMetadata(providerMessageId: string): Promise<MailMessageMetadata | null>;
}

export interface CollectOptions {
  /** Upper bound on the number of distinct ids returned. */
  maxMessages: number;
  /** Requested size of each provider page, between 1 and MAX_PAGE_SIZE. */
  pageSize: number;
}

/**
 * - `rate-limited`: the provider asked to slow down; trying again later works.
 * - `unauthorized`: the grant is no longer valid; the holder has to connect again.
 * - `refused`: the provider refuses this application (for example, its API is switched off).
 * - `not-found`: the message does not exist any more.
 * - `failed`: anything else, usually temporary.
 */
export type MailProviderFailure = 'rate-limited' | 'unauthorized' | 'refused' | 'not-found' | 'failed';

export class MailProviderError extends Error {
  constructor(
    message: string,
    readonly failure: MailProviderFailure = 'failed',
  ) {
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
 * Collects message ids page by page until the provider has no more pages or `maxMessages` distinct
 * ids are gathered. A repeated page token is treated as a provider fault, so the loop cannot run
 * forever. Provider errors are not swallowed.
 */
export const collectMessageIds = async (provider: Pick<MailProvider, 'listMessageIds'>, options: CollectOptions): Promise<string[]> => {
  assertPositiveInteger(options.maxMessages, 'maxMessages', Number.MAX_SAFE_INTEGER);
  assertPositiveInteger(options.pageSize, 'pageSize', MAX_PAGE_SIZE);

  const collected = new Set<string>();
  const seenTokens = new Set<string>();
  let pageToken: string | null = null;

  do {
    const page: MailIdPage = await provider.listMessageIds({ pageToken, pageSize: options.pageSize });

    for (const id of page.ids) {
      collected.add(id);
      if (collected.size >= options.maxMessages) return [...collected];
    }

    if (page.nextPageToken !== null) {
      if (seenTokens.has(page.nextPageToken)) {
        throw new MailProviderError('provider repeated a page token');
      }
      seenTokens.add(page.nextPageToken);
    }
    pageToken = page.nextPageToken;
  } while (pageToken !== null);

  return [...collected];
};

/**
 * Provider port for moving one message to the provider trash (ADR-0055, emenda de 28/12/2026). There
 * is deliberately no delete method: permanent deletion is outside the approved scope.
 */
export interface MailTrashProvider {
  trashMessage(providerMessageId: string): Promise<void>;
}

/** One plain-text message from the mailbox. Used only for a cancellation the user confirmed (ADR-0055, emenda de 30/12/2026). */
export interface MailMessageSender {
  sendMessage(message: { to: string; subject: string; body: string }): Promise<void>;
}

/** Newest messages kept per account; the screen says so when a mailbox reaches it. */
export const MAX_STORED_MESSAGES = 10_000;
