/**
 * Mail message classification (ADR-0055, points 4 and 6). Pure functions over metadata only:
 * no I/O, no bodies, no attachment content, no Prisma types. Thresholds are supplied by the
 * caller (MailPolicy) so no business rule is hard-coded here.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Metadata the application keeps per message. Bodies and attachment content are never stored. */
export interface MailMessageMetadata {
  providerMessageId: string;
  sender: string;
  subject: string;
  receivedAt: Date;
  sizeBytes: number;
  hasAttachments: boolean;
  attachmentBytes: number;
  /** Raw List-Unsubscribe header value, or null when the message did not carry one. */
  listUnsubscribe: string | null;
}

export interface MailPolicy {
  /** A message received strictly more than this many days before `now` is old. */
  oldAfterDays: number;
  /** Attachments totalling at least this many bytes are large. */
  largeAttachmentBytes: number;
}

export interface MessageClassification {
  providerMessageId: string;
  isSubscription: boolean;
  isOld: boolean;
  hasLargeAttachment: boolean;
}

export interface SubscriptionGroup {
  sender: string;
  messageCount: number;
  totalBytes: number;
  providerMessageIds: string[];
  unsubscribeHeader: string;
}

const hasUnsubscribe = (value: string | null): value is string => value !== null && value.trim().length > 0;

export const classifyMessage = (message: MailMessageMetadata, now: Date, policy: MailPolicy): MessageClassification => {
  const ageMs = now.getTime() - message.receivedAt.getTime();

  return {
    providerMessageId: message.providerMessageId,
    isSubscription: hasUnsubscribe(message.listUnsubscribe),
    isOld: ageMs > policy.oldAfterDays * DAY_MS,
    hasLargeAttachment: message.hasAttachments && message.attachmentBytes >= policy.largeAttachmentBytes,
  };
};

/**
 * Groups subscription messages by sender so the user can decide per sender. The unsubscribe
 * header is taken from the first message of each sender; the body is never followed (ADR-0055).
 * Groups are sorted by total size, largest first.
 */
export const groupSubscriptions = (messages: MailMessageMetadata[]): SubscriptionGroup[] => {
  const bySender = new Map<string, SubscriptionGroup>();

  for (const message of messages) {
    if (!hasUnsubscribe(message.listUnsubscribe)) continue;

    const group = bySender.get(message.sender) ?? {
      sender: message.sender,
      messageCount: 0,
      totalBytes: 0,
      providerMessageIds: [],
      unsubscribeHeader: message.listUnsubscribe,
    };
    group.messageCount += 1;
    group.totalBytes += message.sizeBytes;
    group.providerMessageIds.push(message.providerMessageId);
    bySender.set(message.sender, group);
  }

  return [...bySender.values()].sort((a, b) => b.totalBytes - a.totalBytes);
};
