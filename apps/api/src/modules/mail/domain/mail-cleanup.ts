/**
 * Batch cleanup planning (ADR-0055, cleanup rules). Pure function: it builds a preview of the
 * messages a user selected, and never performs the change. Every plan is manual, moves messages
 * to the provider trash only, and requires explicit confirmation before any provider call.
 * Sizes are integer bytes; no money or floating point is involved.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export interface MailCleanupCandidate {
  accountId: string;
  providerMessageId: string;
  sender: string;
  receivedAt: Date;
  sizeBytes: number;
  hasLargeAttachment: boolean;
}

/**
 * Criteria chosen by the user. An absent criterion does not filter. A selection with no criteria
 * selects nothing: an empty request must never touch the mailbox.
 */
export interface MailCleanupSelection {
  senders?: string[];
  olderThanDays?: number;
  onlyLargeAttachments?: boolean;
  /** Chosen messages, one by one. Combined with the other criteria as an intersection. */
  messageIds?: string[];
}

export interface MailCleanupPlan {
  action: 'move-to-trash';
  requiresConfirmation: true;
  providerMessageIds: string[];
  accountIds: string[];
  messageCount: number;
  totalBytes: number;
}

const hasCriteria = (selection: MailCleanupSelection): boolean =>
  (selection.senders !== undefined && selection.senders.length > 0) ||
  selection.olderThanDays !== undefined ||
  selection.onlyLargeAttachments === true ||
  (selection.messageIds !== undefined && selection.messageIds.length > 0);

const matches = (candidate: MailCleanupCandidate, selection: MailCleanupSelection, now: Date): boolean => {
  // Stored addresses are lower-case, while the user may type them in any case.
  const wanted = selection.senders?.map((sender) => sender.trim().toLowerCase()) ?? [];
  if (wanted.length > 0 && !wanted.includes(candidate.sender.toLowerCase())) return false;
  if (selection.messageIds !== undefined && !selection.messageIds.includes(candidate.providerMessageId)) return false;
  if (selection.olderThanDays !== undefined) {
    const ageMs = now.getTime() - candidate.receivedAt.getTime();
    if (!(ageMs > selection.olderThanDays * DAY_MS)) return false;
  }
  if (selection.onlyLargeAttachments === true && !candidate.hasLargeAttachment) return false;
  return true;
};

export const planTrashBatch = (
  candidates: readonly MailCleanupCandidate[],
  selection: MailCleanupSelection,
  now: Date,
): MailCleanupPlan => {
  const selected = hasCriteria(selection) ? candidates.filter((c) => matches(c, selection, now)) : [];

  return {
    action: 'move-to-trash',
    requiresConfirmation: true,
    providerMessageIds: selected.map((c) => c.providerMessageId),
    accountIds: [...new Set(selected.map((c) => c.accountId))].sort(),
    messageCount: selected.length,
    totalBytes: selected.reduce((sum, c) => sum + c.sizeBytes, 0),
  };
};
