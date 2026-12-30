import { canManageMailAccount, type MailActor } from '../domain/mail-access';
import {
  assertUnsubscribeConfirmed,
  MailUnsubscribeError,
  type ConfirmedUnsubscribe,
  type UnsubscribeConfirmation,
  type UnsubscribePreviewFacts,
} from '../domain/mail-unsubscribe';
import { MailProviderError, type MailMessageSender } from '../domain/mail-provider';
import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';
import { toAccess } from './mail-accounts.ports';
import { MailAccountsError } from './mail-accounts.service';
import type { MailMessagesService } from './mail-messages.service';

/**
 * Confirmed cancellation request to a sender (ADR-0055): its one-click link, or one message from the
 * holder's mailbox to the address it indicates. The target is read from the stored metadata, the
 * user's confirmation must repeat what the preview showed, and the audit keeps only the fact and the
 * method. A `null` requester means the feature is off (default), for both methods.
 */

/** Sends the one-click request to the link. Implementations never follow the link's body and never log its URL. */
export interface UnsubscribeRequester {
  request(url: string): Promise<{ status: number }>;
}

/** How the request was made, so the screen can say it. */
export type UnsubscribeMethod = 'ONE_CLICK' | 'EMAIL';

/** Audit of a cancellation request: who, when and how, never the sender, the link or the message ids. */
export interface MailUnsubscribeAuditEntry {
  householdId: string;
  accountId: string;
  actorUserId: string | null;
  method: UnsubscribeMethod;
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
  /** Null when the mailbox cannot send (for example, its OAuth settings are absent). */
  messageSenderFor: (account: MailAccountRecord) => MailMessageSender | null;
  audit: MailUnsubscribeAuditPort;
  now: () => Date;
}

export interface MailUnsubscribeResult {
  requested: true;
  method: UnsubscribeMethod;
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
    let confirmed: ConfirmedUnsubscribe;
    try {
      confirmed = assertUnsubscribeConfirmed(facts, confirmation);
    } catch (error) {
      if (error instanceof MailUnsubscribeError) throw new MailAccountsError('MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH');
      throw error;
    }

    if (confirmed.kind === 'https') await this.requestLink(requester, confirmed.url);
    else await this.sendMessage(record, confirmed);

    const method = confirmed.kind === 'https' ? 'ONE_CLICK' : 'EMAIL';
    await this.deps.audit.recordUnsubscribe({
      householdId: record.householdId,
      accountId: record.id,
      actorUserId: actor.userId ?? null,
      method,
      occurredAt: this.deps.now(),
    });
    return { requested: true, method };
  }

  private async requestLink(requester: UnsubscribeRequester, url: string): Promise<void> {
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
  }

  private async sendMessage(record: MailAccountRecord, message: { address: string; subject: string; body: string }): Promise<void> {
    const mailbox = this.deps.messageSenderFor(record);
    if (mailbox === null) throw new MailAccountsError('MAIL_PROVIDER_UNAVAILABLE');
    try {
      await mailbox.sendMessage({ to: message.address, subject: message.subject, body: message.body });
    } catch (error) {
      if (error instanceof MailAccountsError) throw error;
      const failure = error instanceof MailProviderError ? error.failure : 'failed';
      if (failure === 'unauthorized') throw new MailAccountsError('MAIL_GMAIL_RECONNECT');
      if (failure === 'rate-limited') throw new MailAccountsError('MAIL_PROVIDER_FAILED');
      throw new MailAccountsError('MAIL_UNSUBSCRIBE_FAILED');
    }
  }
}
