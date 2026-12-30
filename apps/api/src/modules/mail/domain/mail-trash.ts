import type { MailCleanupPlan } from './mail-cleanup';
import type { MailTrashProvider } from './mail-provider';

/**
 * Confirmed execution of a cleanup plan (ADR-0055, emenda de 28/12/2026, point 5). The only provider
 * action is `messages.trash`: messages are moved to the trash, never deleted for good. A cleanup runs
 * only when the user's confirmation repeats the exact count and total size shown in the preview. The
 * new messages of a sender the user blocked are the one move without its own confirmation.
 */

/** What the user saw and confirmed in the preview. */
export interface MailTrashConfirmation {
  messageCount: number;
  totalBytes: number;
}

export class MailTrashError extends Error {
  constructor(
    message: string,
    /** Messages already moved to the trash when the error happened. */
    readonly movedIds: readonly string[] = [],
    /** What the provider said, so the screen can tell "connect again" from "wait". */
    readonly reason?: unknown,
  ) {
    super(message);
    this.name = 'MailTrashError';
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

/** Requests in flight at the same time. */
const PARALLEL = 5;

/**
 * Moves messages to the trash, a few at a time, in order. Stops after the first group with a provider
 * failure and reports which were already moved, so the caller can record an honest audit entry.
 */
export const trashInGroups = async (provider: MailTrashProvider, ids: readonly string[]): Promise<{ trashed: number }> => {
  const moved: string[] = [];
  for (let i = 0; i < ids.length; i += PARALLEL) {
    const group = ids.slice(i, i + PARALLEL);
    const results = await Promise.allSettled(group.map((id) => provider.trashMessage(id)));
    moved.push(...group.filter((_, index) => results[index]?.status === 'fulfilled'));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) {
      throw new MailTrashError('provider failed to move a message to the trash', moved, failed.reason);
    }
  }
  return { trashed: moved.length };
};

/** Moves the messages of a plan the user confirmed. */
export const trashPlannedMessages = async (
  provider: MailTrashProvider,
  plan: MailCleanupPlan,
  confirmation: MailTrashConfirmation,
): Promise<{ trashed: number }> => {
  assertTrashConfirmed(plan, confirmation);
  return trashInGroups(provider, plan.providerMessageIds);
};
