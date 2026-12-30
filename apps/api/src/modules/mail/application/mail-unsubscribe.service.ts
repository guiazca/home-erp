import { canManageMailAccount, type MailActor } from '../domain/mail-access';
import {
  assertUnsubscribeConfirmed,
  MailUnsubscribeError,
  type UnsubscribeConfirmation,
  type UnsubscribePreviewFacts,
} from '../domain/mail-unsubscribe';
import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { toAccess } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';
import type { MailMessagesService } from './mail-messages.service';

/**
 * Confirmed request to a sender's https unsubscribe link (ADR-0055). The link is read from the stored
 * metadata, the user's confirmation must repeat the sender, the count and the host, and the audit
 * keeps only the fact of the request. A `null` requester means the feature is off (default).
 */

/** Sends the one-click request to the link. Implementations never follow the link's body and never log its URL. */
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
    if (facts.target.kind === 'https' && !facts.target.oneClick) {
      throw new MailAccountsError('MAIL_UNSUBSCRIBE_NOT_ONE_CLICK');
    }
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
    // A redirect is not a confirmation: the request was not taken (RFC 8058, section 3.1).
    if (status < 200 || status >= 300) {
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
