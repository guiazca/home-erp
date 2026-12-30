import { canManageMailAccount, canReadMailAccount, type MailActor } from '../domain/mail-access';
import type { MailAccountAuditPort, MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { toAccess } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';

/**
 * Blocked senders of an account (ADR-0055, emenda de 30/12/2026). Blocking changes nothing at once: the
 * background read moves to the trash what the sender writes from then on. The sender is not told.
 */

export interface BlockedSender {
  sender: string;
  blockedAt: Date;
}

/** Scoped by household and account. */
export interface MailBlockedSendersStore {
  list(householdId: string, accountId: string): Promise<BlockedSender[]>;
  /** False when the sender was already blocked, or the account is no longer connected. */
  add(householdId: string, accountId: string, sender: string, blockedAt: Date): Promise<boolean>;
  /** False when the sender was not blocked. */
  remove(householdId: string, accountId: string, sender: string): Promise<boolean>;
}

export interface BlockedSenderView {
  sender: string;
  blockedAt: string;
}

export interface MailBlockedSendersDeps {
  accounts: Pick<MailAccountsRepository, 'findById'>;
  store: MailBlockedSendersStore;
  audit: MailAccountAuditPort;
  now: () => Date;
}

export class MailBlockedSendersService {
  constructor(private readonly deps: MailBlockedSendersDeps) {}

  async list(actor: MailActor, accountId: string): Promise<BlockedSenderView[]> {
    const record = await this.load(actor, accountId, canReadMailAccount);
    const rows = await this.deps.store.list(record.householdId, record.id);
    return rows.map((row) => ({ sender: row.sender, blockedAt: row.blockedAt.toISOString() }));
  }

  /** Blocking twice leaves one block, with its first date. */
  async block(actor: MailActor, accountId: string, rawSender: string): Promise<void> {
    const record = await this.load(actor, accountId, canManageMailAccount);
    if (!record.authorized) throw new MailAccountsError('MAIL_ACCOUNT_NOT_AUTHORIZED');
    const sender = rawSender.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(sender)) throw new MailAccountsError('MAIL_BLOCK_SENDER_INVALID');
    // The mailbox also holds what the person sent, which would go to the trash with the rest.
    if (sender === record.providerAccountRef?.toLowerCase()) throw new MailAccountsError('MAIL_BLOCK_OWN_ADDRESS');
    if (await this.deps.store.add(record.householdId, record.id, sender, this.deps.now())) {
      await this.record(actor, record, 'MAIL_SENDER_BLOCKED');
    }
  }

  async unblock(actor: MailActor, accountId: string, rawSender: string): Promise<void> {
    const record = await this.load(actor, accountId, canManageMailAccount);
    if (await this.deps.store.remove(record.householdId, record.id, rawSender.trim().toLowerCase())) {
      await this.record(actor, record, 'MAIL_SENDER_UNBLOCKED');
    }
  }

  private async load(actor: MailActor, accountId: string, allowed: typeof canReadMailAccount): Promise<MailAccountRecord> {
    const record = await this.deps.accounts.findById(actor.householdId, accountId);
    if (record === null || !allowed(actor, toAccess(record))) throw new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');
    return record;
  }

  /** Who and when, never which sender (ADR-0055, point 5). */
  private async record(
    actor: MailActor,
    record: MailAccountRecord,
    action: 'MAIL_SENDER_BLOCKED' | 'MAIL_SENDER_UNBLOCKED',
  ): Promise<void> {
    await this.deps.audit.recordChange({
      action,
      householdId: record.householdId,
      accountId: record.id,
      actorUserId: actor.userId ?? null,
      changedFields: ['blockedSenders'],
      occurredAt: this.deps.now(),
    });
  }
}
