import type { MailCleanupPlan } from './mail-cleanup';
import type { MailTrashProvider } from './mail-provider';

/**
 * Confirmed execution of a cleanup plan (ADR-0055, emenda de 28/12/2026, point 5). The only provider
 * action is `messages.trash`: messages are moved to the trash, never deleted for good. Nothing runs
 * unless the user's confirmation repeats the exact count and total size shown in the preview.
 */

/** What the user saw and confirmed in the preview. */
export interface MailTrashConfirmation {
  messageCount: number;
  totalBytes: number;
}

export class MailTrashError extends Error {
  /** Messages already moved to the trash when the error happened. */
  readonly trashed: number;

  constructor(message: string, trashed = 0) {
    super(message);
    this.name = 'MailTrashError';
    this.trashed = trashed;
  }
}

/**
 * Throws unless the plan is well-formed, non-empty and the confirmation matches it exactly. Called
 * before any provider request, so a mismatch never leaves a partial move behind.
 */
export const assertTrashConfirmed = (plan: MailCleanupPlan, confirmation: MailTrashConfirmation): void => {
  if (plan.action !== 'move-to-trash' || plan.requiresConfirmation !== true) {
    throw new MailTrashError('plan does not allow a trash move');
  }
  if (plan.providerMessageIds.length === 0 || plan.messageCount === 0) {
    throw new MailTrashError('empty plan: nothing to move');
  }
  if (plan.providerMessageIds.length !== plan.messageCount) {
    throw new MailTrashError('plan is inconsistent: message ids do not match the declared count');
  }
  if (confirmation.messageCount !== plan.messageCount || confirmation.totalBytes !== plan.totalBytes) {
    throw new MailTrashError('confirmation does not match the previewed count and size');
  }
};

/**
 * Moves the planned messages to the trash one by one, in plan order. Stops at the first provider
 * failure and reports how many were already moved, so the caller can record an honest audit entry.
 */
export const trashPlannedMessages = async (
  provider: MailTrashProvider,
  plan: MailCleanupPlan,
  confirmation: MailTrashConfirmation,
): Promise<{ trashed: number }> => {
  assertTrashConfirmed(plan, confirmation);

  let trashed = 0;
  for (const providerMessageId of plan.providerMessageIds) {
    try {
      await provider.trashMessage(providerMessageId);
    } catch {
      throw new MailTrashError('provider failed to move a message to the trash', trashed);
    }
    trashed += 1;
  }
  return { trashed };
};
