import { canReadMailAccount, type MailAccountAccess, type MailActor } from '../domain/mail-access';
import { classifyMessage, groupSubscriptions, type MailMessageMetadata, type MailPolicy } from '../domain/mail-classification';
import { searchMessages, type MessageSearchQuery } from '../domain/mail-message-search';
import { planTrashBatch, type MailCleanupPlan, type MailCleanupSelection } from '../domain/mail-cleanup';
import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';

/**
 * Read side of the mail metadata: search, filters and summaries over the stored metadata (ADR-0055,
 * points 1, 5 and 6). Read-only: it never changes the mailbox or the stored rows. Access follows the
 * same rule as the account itself, and an account the actor may not read is reported as not found.
 */

export interface MailMetadataReader {
  listMetadata(householdId: string, accountId: string): Promise<MailMessageMetadata[]>;
}

export interface MailMessagesDeps {
  accounts: Pick<MailAccountsRepository, 'findById'>;
  metadata: MailMetadataReader;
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

export interface MailboxSummary {
  messageCount: number;
  oldCount: number;
  largeAttachmentCount: number;
  subscriptionSenders: SubscriptionSender[];
}

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

const toAccess = (record: MailAccountRecord): MailAccountAccess => ({
  householdId: record.householdId,
  holderPersonId: record.holderPersonId,
  ownerVisible: record.ownerVisible,
  holderActive: record.holderActive,
  disconnected: record.status === 'DISCONNECTED',
});

const notFound = (): MailAccountsError => new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');

export class MailMessagesService {
  constructor(private readonly deps: MailMessagesDeps) {}

  async search(
    actor: MailActor,
    accountId: string,
    query: MessageSearchQuery,
    policy: MailPolicy,
    now: Date,
    options: { limit?: number } = {},
  ): Promise<MessageListing> {
    const limit = options.limit ?? DEFAULT_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      throw new RangeError(`limit must be an integer between 1 and ${MAX_LIMIT}`);
    }

    const messages = await this.readable(actor, accountId);
    const matched = searchMessages(messages, query, now, policy);

    return {
      total: matched.length,
      messages: matched.slice(0, limit).map((message) => toView(message, now, policy)),
    };
  }

  async summary(actor: MailActor, accountId: string, policy: MailPolicy, now: Date): Promise<MailboxSummary> {
    const messages = await this.readable(actor, accountId);
    const classified = messages.map((message) => classifyMessage(message, now, policy));

    return {
      messageCount: messages.length,
      oldCount: classified.filter((c) => c.isOld).length,
      largeAttachmentCount: classified.filter((c) => c.hasLargeAttachment).length,
      subscriptionSenders: groupSubscriptions(messages).map((group) => ({
        sender: group.sender,
        messageCount: group.messageCount,
        totalBytes: group.totalBytes,
      })),
    };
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
