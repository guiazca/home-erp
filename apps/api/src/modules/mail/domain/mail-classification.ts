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
  /** True when the message offers one-click cancellation (RFC 8058, List-Unsubscribe-Post). */
  listUnsubscribePost?: boolean;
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

/**
 * Reduces a sender to a comparable address: the part inside `<...>` when present, trimmed and
 * lower-cased. Grouping by this key keeps case and display-name variants of one address together.
 */
export const normalizeSender = (sender: string): string => {
  const address = /<([^>]+)>/.exec(sender)?.[1] ?? sender;
  return address.trim().toLowerCase();
};

export const classifyMessage = (message: MailMessageMetadata, now: Date, policy: MailPolicy): MessageClassification => {
  const ageMs = now.getTime() - message.receivedAt.getTime();
  // An unreadable date must not become "not old" silently (L03-26): reject it at the domain boundary.
  if (Number.isNaN(ageMs)) throw new RangeError(`Invalid receivedAt for message ${message.providerMessageId}`);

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

    const sender = normalizeSender(message.sender);
    const group = bySender.get(sender) ?? {
      sender,
      messageCount: 0,
      totalBytes: 0,
      providerMessageIds: [],
      unsubscribeHeader: message.listUnsubscribe,
    };
    group.messageCount += 1;
    group.totalBytes += message.sizeBytes;
    group.providerMessageIds.push(message.providerMessageId);
    bySender.set(sender, group);
  }

  return [...bySender.values()].sort((a, b) => b.totalBytes - a.totalBytes);
};
