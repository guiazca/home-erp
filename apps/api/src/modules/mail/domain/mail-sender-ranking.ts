/**
 * Sender ranking for the cleanup screens (ADR-0055). Pure function over metadata only: no I/O,
 * no bodies, no Prisma types. Reuses the message classification so the thresholds stay
 * supplied by the caller (MailPolicy) and no business rule is hard-coded here.
 */
import { classifyMessage, type MailMessageMetadata, type MailPolicy } from './mail-classification';

export interface SenderRankingEntry {
  /** Normalised sender address (trimmed, lower case). */
  sender: string;
  messageCount: number;
  totalBytes: number;
  oldCount: number;
  largeAttachmentCount: number;
  providerMessageIds: string[];
}

const normaliseSender = (sender: string): string => sender.trim().toLowerCase();

/**
 * Ranks senders by total size, then by message count, then by sender address, so the order is
 * stable and does not depend on the input order. The result is for the user to decide on; it
 * never changes the mailbox.
 */
export const rankSenders = (messages: MailMessageMetadata[], now: Date, policy: MailPolicy): SenderRankingEntry[] => {
  const bySender = new Map<string, SenderRankingEntry>();

  for (const message of messages) {
    const sender = normaliseSender(message.sender);
    const entry = bySender.get(sender) ?? {
      sender,
      messageCount: 0,
      totalBytes: 0,
      oldCount: 0,
      largeAttachmentCount: 0,
      providerMessageIds: [],
    };
    const classification = classifyMessage(message, now, policy);

    entry.messageCount += 1;
    entry.totalBytes += message.sizeBytes;
    entry.oldCount += classification.isOld ? 1 : 0;
    entry.largeAttachmentCount += classification.hasLargeAttachment ? 1 : 0;
    entry.providerMessageIds.push(message.providerMessageId);
    bySender.set(sender, entry);
  }

  return [...bySender.values()].sort(
    (a, b) => b.totalBytes - a.totalBytes || b.messageCount - a.messageCount || a.sender.localeCompare(b.sender),
  );
};
