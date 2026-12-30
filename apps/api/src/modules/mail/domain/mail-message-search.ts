/**
 * Search and organisation of message metadata (ADR-0055, points 5 and 6). Pure function over
 * metadata only: no I/O, no bodies, no Prisma types. Filters are optional and combine with AND.
 * Thresholds for "old" and "large attachment" come from the caller (MailPolicy), as in
 * mail-classification.ts. The result is for the user to read; it never changes the mailbox.
 */
import { classifyMessage, type MailMessageMetadata, type MailPolicy } from './mail-classification';

export interface MessageSearchQuery {
  /** Case-insensitive text matched against sender or subject. Blank means no text filter. */
  text?: string;
  /** Only this sender address, exactly: the group of one sender. */
  sender?: string;
  /** Keep only messages with a List-Unsubscribe header. */
  onlySubscriptions?: boolean;
  /** Keep only messages older than the policy threshold. */
  onlyOld?: boolean;
  /** Keep only messages whose attachments reach the policy's large-attachment threshold. */
  onlyLargeAttachments?: boolean;
  /** Inclusive lower bound on receivedAt. */
  receivedFrom?: Date;
  /** Inclusive upper bound on receivedAt. */
  receivedTo?: Date;
  /** Keep only messages whose total size is at least this many bytes. */
  minSizeBytes?: number;
}

const normalise = (value: string): string => value.trim().toLowerCase();

const matchesText = (message: MailMessageMetadata, text: string): boolean =>
  message.sender.toLowerCase().includes(text) || message.subject.toLowerCase().includes(text);

/**
 * Returns the messages that match every filter in the query, newest first, with the provider
 * message id as a stable tie-break. The input array is not modified.
 */
export const searchMessages = (
  messages: MailMessageMetadata[],
  query: MessageSearchQuery,
  now: Date,
  policy: MailPolicy,
): MailMessageMetadata[] => {
  if (query.receivedFrom && query.receivedTo && query.receivedFrom.getTime() > query.receivedTo.getTime()) {
    throw new RangeError('receivedFrom must not be later than receivedTo');
  }
  if (query.minSizeBytes !== undefined && query.minSizeBytes < 0) {
    throw new RangeError('minSizeBytes must not be negative');
  }

  const text = query.text === undefined ? '' : normalise(query.text);

  return messages
    .filter((message) => {
      if (query.sender !== undefined && message.sender !== normalise(query.sender)) return false;
      if (text !== '' && !matchesText(message, text)) return false;
      if (query.receivedFrom && message.receivedAt.getTime() < query.receivedFrom.getTime()) return false;
      if (query.receivedTo && message.receivedAt.getTime() > query.receivedTo.getTime()) return false;
      if (query.minSizeBytes !== undefined && message.sizeBytes < query.minSizeBytes) return false;

      if (query.onlySubscriptions || query.onlyOld || query.onlyLargeAttachments) {
        const classification = classifyMessage(message, now, policy);
        if (query.onlySubscriptions && !classification.isSubscription) return false;
        if (query.onlyOld && !classification.isOld) return false;
        if (query.onlyLargeAttachments && !classification.hasLargeAttachment) return false;
      }

      return true;
    })
    .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || a.providerMessageId.localeCompare(b.providerMessageId));
};
