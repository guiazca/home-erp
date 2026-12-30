import { canManageMailAccount, type MailActor } from '../domain/mail-access';
import type { MailPolicy } from '../domain/mail-classification';
import { assertTrashConfirmed, MailTrashError, trashPlannedMessages, type MailTrashConfirmation } from '../domain/mail-trash';
import { MailProviderError, type MailTrashProvider } from '../domain/mail-provider';
import type { MailCleanupSelection } from '../domain/mail-cleanup';
import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { toAccess } from './mail-accounts.ports';
import { MailAccountsError, type MailAccountsErrorCode } from './mail-accounts.service';
import type { MailMessagesService } from './mail-messages.service';

/**
 * Confirmed move of previewed messages to the provider trash (ADR-0055, emenda de 28/12/2026). The
 * plan is recomputed from the stored metadata, never taken from the client, and the user's
 * confirmation must repeat its count and size. Only `messages.trash` is ever called.
 */

/** Removes stored metadata rows of messages that are no longer in the mailbox. Scoped by household and account. */
export interface MailMetadataRemover {
  removeMetadata(householdId: string, accountId: string, providerMessageIds: string[]): Promise<void>;
}

/** Audit of a trash move: counts only, never senders, subjects or message ids (ADR-0055, point 5). */
export interface MailTrashAuditEntry {
  householdId: string;
  accountId: string;
  actorUserId: string | null;
  trashedCount: number;
  /** Moved by a block the user made earlier, not by a confirmation. */
  byBlock?: boolean;
  occurredAt: Date;
}

export interface MailTrashAuditPort {
  recordTrash(entry: MailTrashAuditEntry): Promise<void> | void;
}

export interface MailCleanupDeps {
  accounts: Pick<MailAccountsRepository, 'findById'>;
  messages: Pick<MailMessagesService, 'cleanupPreview'>;
  /** Null when the provider cannot move messages (for example, its OAuth settings are absent). */
  trashProviderFor: (account: MailAccountRecord) => MailTrashProvider | null;
  metadata: MailMetadataRemover;
  audit: MailTrashAuditPort;
  now: () => Date;
}

export interface MailCleanupResult {
  trashed: number;
}

/** The code of a failed move: what the holder can do about it. */
const trashFailure = (reason: unknown): MailAccountsErrorCode => {
  if (reason instanceof MailAccountsError) return reason.code;
  if (reason instanceof MailProviderError && reason.failure === 'unauthorized') return 'MAIL_GMAIL_RECONNECT';
  if (reason instanceof MailProviderError && reason.failure === 'rate-limited') return 'MAIL_TRASH_RATE_LIMITED';
  return 'MAIL_TRASH_FAILED';
};

export class MailCleanupService {
  constructor(private readonly deps: MailCleanupDeps) {}

  async execute(
    actor: MailActor,
    accountId: string,
    selection: MailCleanupSelection,
    policy: MailPolicy,
    confirmation: MailTrashConfirmation,
  ): Promise<MailCleanupResult> {
    const record = await this.deps.accounts.findById(actor.householdId, accountId);
    if (record === null || !canManageMailAccount(actor, toAccess(record))) {
      throw new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');
    }

    const provider = this.deps.trashProviderFor(record);
    if (provider === null) {
      throw new MailAccountsError('MAIL_PROVIDER_UNAVAILABLE');
    }

    const plan = await this.deps.messages.cleanupPreview(actor, accountId, selection, policy, this.deps.now());
    if (plan.messageCount === 0) {
      throw new MailAccountsError('MAIL_CLEANUP_EMPTY');
    }
    try {
      assertTrashConfirmed(plan, confirmation);
    } catch (error) {
      if (error instanceof MailTrashError) throw new MailAccountsError('MAIL_CLEANUP_CONFIRMATION_MISMATCH');
      throw error;
    }

    try {
      await trashPlannedMessages(provider, plan, confirmation);
    } catch (error) {
      if (error instanceof MailTrashError) {
        await this.settle(actor, record, error.movedIds);
        throw new MailAccountsError(trashFailure(error.reason));
      }
      throw error;
    }

    await this.settle(actor, record, plan.providerMessageIds);
    return { trashed: plan.providerMessageIds.length };
  }

  /** Forgets the metadata of messages that were moved and records the count. Nothing is written when none moved. */
  private async settle(actor: MailActor, record: MailAccountRecord, movedIds: readonly string[]): Promise<void> {
    if (movedIds.length === 0) return;
    await this.deps.metadata.removeMetadata(record.householdId, record.id, [...movedIds]);
    await this.deps.audit.recordTrash({
      householdId: record.householdId,
      accountId: record.id,
      actorUserId: actor.userId ?? null,
      trashedCount: movedIds.length,
      occurredAt: this.deps.now(),
    });
  }
}
