import { canManageMailAccount, type MailAccountAccess, type MailActor } from '../domain/mail-access';
import {
  assertUnsubscribeConfirmed,
  MailUnsubscribeError,
  type UnsubscribeConfirmation,
  type UnsubscribePreviewFacts,
} from '../domain/mail-unsubscribe';
import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';
import type { MailMessagesService } from './mail-messages.service';

/**
 * Confirmed request to a sender's https unsubscribe link (ADR-0055). The link is read from the stored
 * metadata, the user's confirmation must repeat the sender, the count and the host, and the audit
 * keeps only the fact of the request. A `null` requester means the feature is off (default).
 */

/** Sends one request to the link. Implementations never follow the link's body and never log its URL. */
export interface UnsubscribeRequester {
  request(url: string): Promise<{ status: number }>;
}

/** Audit of a cancellation request: who and when, never the sender, the link or the message ids. */
export interface MailUnsubscribeAuditEntry {
  householdId: string;
  accountId: string;
  actorUserId: string | null;
  occurredAt: Date;
}

export interface MailUnsubscribeAuditPort {
  recordUnsubscribe(entry: MailUnsubscribeAuditEntry): Promise<void> | void;
}

export interface MailUnsubscribeDeps {
  accounts: Pick<MailAccountsRepository, 'findById'>;
  messages: Pick<MailMessagesService, 'unsubscribePreview'>;
  /** Null when the feature is off; the request then answers 503 and nothing is sent. */
  requesterFor: (account: MailAccountRecord) => UnsubscribeRequester | null;
  audit: MailUnsubscribeAuditPort;
  now: () => Date;
}

export interface MailUnsubscribeResult {
  requested: true;
  httpStatus: number;
}

const toAccess = (record: MailAccountRecord): MailAccountAccess => ({
  householdId: record.householdId,
  holderPersonId: record.holderPersonId,
  ownerVisible: record.ownerVisible,
  holderActive: record.holderActive,
  disconnected: record.status === 'DISCONNECTED',
});

export class MailUnsubscribeService {
  constructor(private readonly deps: MailUnsubscribeDeps) {}

  async execute(
    actor: MailActor,
    accountId: string,
    sender: string,
    confirmation: UnsubscribeConfirmation,
  ): Promise<MailUnsubscribeResult> {
    const record = await this.deps.accounts.findById(actor.householdId, accountId);
    if (record === null || !canManageMailAccount(actor, toAccess(record))) {
      throw new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');
    }

    const requester = this.deps.requesterFor(record);
    if (requester === null) {
      throw new MailAccountsError('MAIL_UNSUBSCRIBE_UNAVAILABLE');
    }

    const facts: UnsubscribePreviewFacts = await this.deps.messages.unsubscribePreview(actor, accountId, sender);
    let url: string;
    try {
      ({ url } = assertUnsubscribeConfirmed(facts, confirmation));
    } catch (error) {
      if (error instanceof MailUnsubscribeError) throw new MailAccountsError('MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH');
      throw error;
    }

    let status: number;
    try {
      ({ status } = await requester.request(url));
    } catch {
      // The error is dropped on purpose: it may carry the link, which holds a token.
      throw new MailAccountsError('MAIL_UNSUBSCRIBE_FAILED');
    }
    if (status >= 400) {
      throw new MailAccountsError('MAIL_UNSUBSCRIBE_FAILED');
    }

    await this.deps.audit.recordUnsubscribe({
      householdId: record.householdId,
      accountId: record.id,
      actorUserId: actor.userId ?? null,
      occurredAt: this.deps.now(),
    });
    return { requested: true, httpStatus: status };
  }
}
