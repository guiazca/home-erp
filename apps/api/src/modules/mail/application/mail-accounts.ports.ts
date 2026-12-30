import type { MailAccountAccess } from '../domain/mail-access';

/** Why the last read of a mailbox stopped: connect again, the provider refuses this application, or a passing failure. */
export type MailSyncErrorCode = 'RECONNECT' | 'REFUSED' | 'TEMPORARY';

/** Persistence port of the mail accounts. Every call is scoped by householdId (ADR-0055, point 5). */

export type MailProviderName = 'GMAIL' | 'OUTLOOK';
export type MailAccountStatusName = 'CONNECTED' | 'DISCONNECTED';

export interface MailAccountRecord {
  id: string;
  householdId: string;
  holderPersonId: string;
  provider: MailProviderName;
  label: string;
  providerAccountRef: string | null;
  status: MailAccountStatusName;
  ownerVisible: boolean;
  /** Read from the holder person. False once the holder has been archived (left the household). */
  holderActive: boolean;
  connectedAt: Date;
  disconnectedAt: Date | null;
  /** True once the holder has authorized the mailbox at the provider. Read from the stored grant. */
  authorized: boolean;
  lastSyncedAt: Date | null;
  lastSyncError: MailSyncErrorCode | null;
}

/** What the access rules read from an account. */
export const toAccess = (record: MailAccountRecord): MailAccountAccess => ({
  householdId: record.householdId,
  holderPersonId: record.holderPersonId,
  ownerVisible: record.ownerVisible,
  holderActive: record.holderActive,
  disconnected: record.status === 'DISCONNECTED',
});

export interface MailAccountsRepository {
  listByHousehold(householdId: string): Promise<MailAccountRecord[]>;
  findById(householdId: string, id: string): Promise<MailAccountRecord | null>;
  insert(record: MailAccountRecord): Promise<void>;
  update(
    householdId: string,
    id: string,
    patch: Partial<Pick<MailAccountRecord, 'ownerVisible' | 'status' | 'disconnectedAt'>>,
  ): Promise<void>;
}

/** Background reads of a mailbox (ADR-0011). Scoped by household like everything else. */
export interface MailSyncRequests {
  /** Asks for a read now. A read already waiting is brought forward instead of repeated. */
  request(householdId: string, accountId: string): Promise<void>;
  /** Accounts of the household with a read waiting or running. */
  pendingAccountIds(householdId: string): Promise<Set<string>>;
}

/** Audit entry of what was done to an account (ADR-0055, point 5). Only field names, never values or message data. */
export type MailAccountAction =
  | 'MAIL_ACCOUNT_UPDATED'
  | 'MAIL_ACCOUNT_AUTHORIZED'
  | 'MAIL_ACCOUNT_DISCONNECTED'
  | 'MAIL_MESSAGE_READ'
  | 'MAIL_SENDER_BLOCKED'
  | 'MAIL_SENDER_UNBLOCKED';

export interface MailAccountAuditEntry {
  action: MailAccountAction;
  householdId: string;
  accountId: string;
  actorUserId: string | null;
  changedFields: string[];
  occurredAt: Date;
}

/** Port of the mail audit trail. Implemented on the platform audit table (core.audit_events). */
export interface MailAccountAuditPort {
  recordChange(entry: MailAccountAuditEntry): Promise<void> | void;
}
