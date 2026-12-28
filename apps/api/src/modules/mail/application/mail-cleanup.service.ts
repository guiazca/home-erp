import { canManageMailAccount, type MailAccountAccess, type MailActor } from '../domain/mail-access';
import type { MailPolicy } from '../domain/mail-classification';
import { assertTrashConfirmed, MailTrashError, trashPlannedMessages, type MailTrashConfirmation } from '../domain/mail-trash';
import type { MailTrashProvider } from '../domain/mail-provider';
import type { MailCleanupSelection } from '../domain/mail-cleanup';
import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';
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

const toAccess = (record: MailAccountRecord): MailAccountAccess => ({
  householdId: record.householdId,
  holderPersonId: record.holderPersonId,
  ownerVisible: record.ownerVisible,
  holderActive: record.holderActive,
  disconnected: record.status === 'DISCONNECTED',
});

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
        await this.settle(actor, record, plan.providerMessageIds.slice(0, error.trashed));
        throw new MailAccountsError('MAIL_TRASH_FAILED');
      }
      throw error;
    }

    await this.settle(actor, record, plan.providerMessageIds);
    return { trashed: plan.providerMessageIds.length };
  }

  /** Forgets the metadata of messages that were moved and records the count. Nothing is written when none moved. */
  private async settle(actor: MailActor, record: MailAccountRecord, movedIds: string[]): Promise<void> {
    if (movedIds.length === 0) return;
    await this.deps.metadata.removeMetadata(record.householdId, record.id, movedIds);
    await this.deps.audit.recordTrash({
      householdId: record.householdId,
      accountId: record.id,
      actorUserId: actor.userId ?? null,
      trashedCount: movedIds.length,
      occurredAt: this.deps.now(),
    });
  }
}
