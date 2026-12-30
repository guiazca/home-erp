import { rankSenders } from '../domain/mail-sender-ranking';
import type { ReadableText as ReadableMessageText } from '../domain/gmail-message-text';
import { MailProviderError } from '../domain/mail-provider';
import { canReadMailAccount, type MailActor } from '../domain/mail-access';
import { classifyMessage, groupSubscriptions, type MailMessageMetadata, type MailPolicy } from '../domain/mail-classification';
import { searchMessages, type MessageSearchQuery } from '../domain/mail-message-search';
import { MAX_STORED_MESSAGES } from '../domain/mail-provider';
import { planTrashBatch, type MailCleanupPlan, type MailCleanupSelection } from '../domain/mail-cleanup';
import { chooseUnsubscribeTarget, type UnsubscribeChoice } from '../domain/unsubscribe-target';
import type { MailAccountAuditPort, MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { toAccess } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';

/**
 * Read side of the mail metadata: search, filters and summaries over the stored metadata (ADR-0055,
 * points 1, 5 and 6). Read-only: it never changes the mailbox or the stored rows. Access follows the
 * same rule as the account itself, and an account the actor may not read is reported as not found.
 */

export interface MailMetadataReader {
  listMetadata(householdId: string, accountId: string): Promise<MailMessageMetadata[]>;
  findMetadata(householdId: string, accountId: string, providerMessageId: string): Promise<MailMessageMetadata | null>;
}

/** Reads the text of one message from the provider (ADR-0055, reading on demand). Null when no provider exists. */
export interface MailMessageTextReader {
  readMessageText(providerMessageId: string): Promise<ReadableMessageText>;
}

export interface MailMessagesDeps {
  accounts: Pick<MailAccountsRepository, 'findById'>;
  metadata: MailMetadataReader;
  /** Opening a message is recorded: who and when, never which message (ADR-0055, point 5). */
  audit: MailAccountAuditPort;
  now: () => Date;
  /** Optional: without it the text route answers that the provider is unavailable. */
  textReaderFor?: (account: MailAccountRecord) => MailMessageTextReader | null;
}

export interface MessageView {
  providerMessageId: string;
  sender: string;
  subject: string;
  receivedAt: string;
  sizeBytes: number;
  hasAttachments: boolean;
  attachmentBytes: number;
  isSubscription: boolean;
  isOld: boolean;
  hasLargeAttachment: boolean;
}

export interface MessageListing {
  /** Messages matching every filter, before the page limit. */
  total: number;
  messages: MessageView[];
}

export interface SubscriptionSender {
  sender: string;
  messageCount: number;
  totalBytes: number;
}

export interface MessageTextView extends MessageView {
  text: string;
  truncated: boolean;
}

export interface SenderTotal {
  sender: string;
  messageCount: number;
  totalBytes: number;
}

export interface MailboxSummary {
  messageCount: number;
  oldCount: number;
  largeAttachmentCount: number;
  subscriptionSenders: SubscriptionSender[];
  /** Every sender of the account, ranked by total size then count (ADR-0055: the user decides, nothing changes). */
  senders: SenderTotal[];
  /** Only the newest MAX_STORED_MESSAGES are kept, so older mail is not counted here. */
  limitReached: boolean;
}

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

const notFound = (): MailAccountsError => new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');

export interface UnsubscribePreview {
  sender: string;
  basedOnMessageCount: number;
  target: UnsubscribeChoice;
}

export class MailMessagesService {
  constructor(private readonly deps: MailMessagesDeps) {}

  async search(
    actor: MailActor,
    accountId: string,
    query: MessageSearchQuery,
    policy: MailPolicy,
    now: Date,
    options: { limit?: number; offset?: number } = {},
  ): Promise<MessageListing> {
    const limit = options.limit ?? DEFAULT_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      throw new RangeError(`limit must be an integer between 1 and ${MAX_LIMIT}`);
    }

    const messages = await this.readable(actor, accountId);
    const matched = searchMessages(messages, query, now, policy);
    const offset = options.offset ?? 0;

    return {
      total: matched.length,
      messages: matched.slice(offset, offset + limit).map((message) => toView(message, now, policy)),
    };
  }

  async summary(actor: MailActor, accountId: string, policy: MailPolicy, now: Date): Promise<MailboxSummary> {
    const messages = await this.readable(actor, accountId);
    const classified = messages.map((message) => classifyMessage(message, now, policy));

    return {
      messageCount: messages.length,
      limitReached: messages.length >= MAX_STORED_MESSAGES,
      oldCount: classified.filter((c) => c.isOld).length,
      largeAttachmentCount: classified.filter((c) => c.hasLargeAttachment).length,
      subscriptionSenders: groupSubscriptions(messages).map((group) => ({
        sender: group.sender,
        messageCount: group.messageCount,
        totalBytes: group.totalBytes,
      })),
      senders: rankSenders(messages, now, policy).map((entry) => ({
        sender: entry.sender,
        messageCount: entry.messageCount,
        totalBytes: entry.totalBytes,
      })),
    };
  }

  /**
   * Text of one stored message, read on demand from the provider (ADR-0055, reading rule). Only ids stored
   * for this account are accepted, so the provider is never asked for other mail. Nothing is written.
   */
  async messageText(
    actor: MailActor,
    accountId: string,
    providerMessageId: string,
    policy: MailPolicy,
    now: Date,
  ): Promise<MessageTextView> {
    const record = await this.deps.accounts.findById(actor.householdId, accountId);
    if (record === null || !canReadMailAccount(actor, toAccess(record))) throw notFound();

    const message = await this.deps.metadata.findMetadata(record.householdId, record.id, providerMessageId);
    if (!message) throw new MailAccountsError('MAIL_MESSAGE_NOT_FOUND');

    const reader = this.deps.textReaderFor?.(record) ?? null;
    if (reader === null) throw new MailAccountsError('MAIL_PROVIDER_UNAVAILABLE');

    let text: ReadableMessageText;
    try {
      text = await reader.readMessageText(providerMessageId);
    } catch (error) {
      if (!(error instanceof MailProviderError)) throw error;
      if (error.failure === 'not-found') throw new MailAccountsError('MAIL_MESSAGE_NOT_FOUND');
      throw new MailAccountsError(error.failure === 'unauthorized' ? 'MAIL_GMAIL_RECONNECT' : 'MAIL_PROVIDER_FAILED');
    }
    await this.deps.audit.recordChange({
      action: 'MAIL_MESSAGE_READ',
      householdId: record.householdId,
      accountId: record.id,
      actorUserId: actor.userId ?? null,
      changedFields: [],
      occurredAt: this.deps.now(),
    });
    return { ...toView(message, now, policy), text: text.text, truncated: text.truncated };
  }

  /**
   * Preview of a batch cleanup: which stored messages a selection would move to the trash. Read-only:
   * it calls no provider and changes no row. The confirmed move is a later step (ADR-0055, cleanup).
   */
  async cleanupPreview(
    actor: MailActor,
    accountId: string,
    selection: MailCleanupSelection,
    policy: MailPolicy,
    now: Date,
  ): Promise<MailCleanupPlan> {
    const messages = await this.readable(actor, accountId);
    const candidates = messages.map((message) => ({
      accountId,
      providerMessageId: message.providerMessageId,
      sender: message.sender,
      receivedAt: message.receivedAt,
      sizeBytes: message.sizeBytes,
      hasLargeAttachment: classifyMessage(message, now, policy).hasLargeAttachment,
    }));
    return planTrashBatch(candidates, selection, now);
  }

  /**
   * Preview of a subscription cancellation: the safe List-Unsubscribe target of the newest message
   * from the sender that carries one. Read-only: it never fetches the link, never sends a message and
   * changes no row. Executing the target is a separate, user-confirmed step (ADR-0055, point 4).
   */
  async unsubscribePreview(actor: MailActor, accountId: string, sender: string): Promise<UnsubscribePreview> {
    const messages = await this.readable(actor, accountId);
    const address = sender.trim().toLowerCase();
    const fromSender = messages.filter((message) => message.sender === address);
    const withHeader = fromSender
      .filter((message) => message.listUnsubscribe !== null && message.listUnsubscribe.trim().length > 0)
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
    const newest = withHeader[0];
    const target: UnsubscribeChoice = newest
      ? chooseUnsubscribeTarget(newest.listUnsubscribe, newest.listUnsubscribePost === true)
      : { kind: 'none', reason: 'no-header' };
    return { sender: address, basedOnMessageCount: withHeader.length, target };
  }

  /** Loads the account and the metadata only when the actor may read them; otherwise not found. */
  private async readable(actor: MailActor, accountId: string): Promise<MailMessageMetadata[]> {
    const record = await this.deps.accounts.findById(actor.householdId, accountId);
    if (record === null || !canReadMailAccount(actor, toAccess(record))) {
      throw notFound();
    }
    return this.deps.metadata.listMetadata(record.householdId, record.id);
  }
}

const toView = (message: MailMessageMetadata, now: Date, policy: MailPolicy): MessageView => {
  const classification = classifyMessage(message, now, policy);
  return {
    providerMessageId: message.providerMessageId,
    sender: message.sender,
    subject: message.subject,
    receivedAt: message.receivedAt.toISOString(),
    sizeBytes: message.sizeBytes,
    hasAttachments: message.hasAttachments,
    attachmentBytes: message.attachmentBytes,
    isSubscription: classification.isSubscription,
    isOld: classification.isOld,
    hasLargeAttachment: classification.hasLargeAttachment,
  };
};
