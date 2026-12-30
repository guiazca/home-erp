import { canManageMailAccount, canReadMailAccount, type MailActor } from '../domain/mail-access';
import type {
  MailAccountAuditPort,
  MailAccountRecord,
  MailAccountsRepository,
  MailProviderName,
  MailSyncErrorCode,
  MailSyncRequests,
} from './mail-accounts.ports';
import { toAccess } from './mail-accounts.ports';

export type MailAccountsErrorCode =
  | 'MAIL_ACCOUNT_NOT_FOUND'
  | 'MAIL_MESSAGE_NOT_FOUND'
  | 'MAIL_MESSAGE_ID_INVALID'
  | 'MAIL_ACCOUNT_FORBIDDEN'
  | 'MAIL_ACCOUNT_LABEL_INVALID'
  | 'MAIL_OAUTH_STATE_INVALID'
  | 'MAIL_OAUTH_EXCHANGE_FAILED'
  | 'MAIL_GMAIL_RECONNECT'
  | 'MAIL_ACCOUNT_NOT_AUTHORIZED'
  | 'MAIL_PROVIDER_FAILED'
  | 'MAIL_PROVIDER_UNAVAILABLE'
  | 'MAIL_CLEANUP_EMPTY'
  | 'MAIL_CLEANUP_CONFIRMATION_MISMATCH'
  | 'MAIL_TRASH_FAILED'
  | 'MAIL_TRASH_RATE_LIMITED'
  | 'MAIL_UNSUBSCRIBE_NOT_ONE_CLICK'
  | 'MAIL_UNSUBSCRIBE_UNAVAILABLE'
  | 'MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH'
  | 'MAIL_UNSUBSCRIBE_FAILED'
  | 'MAIL_BLOCK_SENDER_INVALID'
  | 'MAIL_BLOCK_OWN_ADDRESS';

/** Error with a stable message code. The HTTP layer maps it; no stack or internals leave here. */
export class MailAccountsError extends Error {
  constructor(readonly code: MailAccountsErrorCode) {
    super(code);
  }
}

/** Public shape of an account. Household and holder identifiers never leave the server. */
export interface MailAccountView {
  id: string;
  provider: MailProviderName;
  label: string;
  providerAccountRef: string | null;
  status: MailAccountRecord['status'];
  ownerVisible: boolean;
  connectedAt: string;
  disconnectedAt: string | null;
  /** The actor is the titular: only the titular authorizes the mailbox and changes `ownerVisible`. */
  isHolder: boolean;
  authorized: boolean;
  lastSyncedAt: string | null;
  syncError: MailSyncErrorCode | null;
  /** A read of the mailbox is waiting or running. */
  syncing: boolean;
}

export interface MailAccountsDeps {
  repo: MailAccountsRepository;
  audit: MailAccountAuditPort;
  now: () => Date;
  newId: () => string;
  sync: MailSyncRequests;
  /** Revokes the grant at the provider. Absent when no provider is configured. */
  revokeAccess?: (householdId: string, accountId: string) => Promise<void>;
}

const MAX_LABEL = 80;

const toView = (actor: MailActor, r: MailAccountRecord, syncing: boolean): MailAccountView => ({
  id: r.id,
  provider: r.provider,
  label: r.label,
  providerAccountRef: r.providerAccountRef,
  status: r.status,
  ownerVisible: r.ownerVisible,
  connectedAt: r.connectedAt.toISOString(),
  disconnectedAt: r.disconnectedAt ? r.disconnectedAt.toISOString() : null,
  isHolder: isTitular(actor, r),
  authorized: r.authorized,
  lastSyncedAt: r.lastSyncedAt ? r.lastSyncedAt.toISOString() : null,
  syncError: r.lastSyncError,
  syncing,
});

/**
 * Mail accounts (ADR-0055). Rules live in domain/mail-access; this service only loads,
 * checks and persists. Not-found is returned to anyone who cannot read the account, so
 * another household's account is indistinguishable from a missing one.
 */
export class MailAccountsService {
  constructor(private readonly deps: MailAccountsDeps) {}

  async list(actor: MailActor): Promise<MailAccountView[]> {
    const rows = await this.deps.repo.listByHousehold(actor.householdId);
    const syncing = await this.deps.sync.pendingAccountIds(actor.householdId);
    return rows.filter((r) => canReadMailAccount(actor, toAccess(r))).map((r) => toView(actor, r, syncing.has(r.id)));
  }

  /** Registers an account whose titular is the actor. Only a person can be a titular. */
  async connect(
    actor: MailActor,
    input: { provider: MailProviderName; label: string; ownerVisible: boolean; providerAccountRef?: string | null },
  ): Promise<MailAccountView> {
    if (actor.personId === null) throw new MailAccountsError('MAIL_ACCOUNT_FORBIDDEN');
    const label = input.label.trim();
    if (label.length === 0 || label.length > MAX_LABEL) throw new MailAccountsError('MAIL_ACCOUNT_LABEL_INVALID');

    const record: MailAccountRecord = {
      id: this.deps.newId(),
      householdId: actor.householdId,
      holderPersonId: actor.personId,
      provider: input.provider,
      label,
      providerAccountRef: input.providerAccountRef ?? null,
      status: 'CONNECTED',
      ownerVisible: input.ownerVisible,
      holderActive: true,
      connectedAt: this.deps.now(),
      disconnectedAt: null,
      authorized: false,
      lastSyncedAt: null,
      lastSyncError: null,
    };
    await this.deps.repo.insert(record);
    return toView(actor, record, false);
  }

  /** Only the titular changes the flag (ADR-0055, points 1 and 5). OWNER cannot. */
  async setOwnerVisible(actor: MailActor, id: string, ownerVisible: boolean): Promise<MailAccountView> {
    const record = await this.loadReadable(actor, id);
    if (!isTitular(actor, record)) throw new MailAccountsError('MAIL_ACCOUNT_FORBIDDEN');
    if (record.ownerVisible === ownerVisible) return this.view(actor, record);
    await this.deps.repo.update(actor.householdId, id, { ownerVisible });
    await this.deps.audit.recordChange({
      action: 'MAIL_ACCOUNT_UPDATED',
      householdId: actor.householdId,
      accountId: id,
      actorUserId: actor.userId ?? null,
      changedFields: ['ownerVisible'],
      occurredAt: this.deps.now(),
    });
    return this.view(actor, { ...record, ownerVisible });
  }

  /** Asks for a read of the mailbox now. Who may manage the account may ask; the read itself runs in the background. */
  async requestSync(actor: MailActor, id: string): Promise<MailAccountView> {
    const record = await this.loadReadable(actor, id);
    if (!canManageMailAccount(actor, toAccess(record))) throw new MailAccountsError('MAIL_ACCOUNT_FORBIDDEN');
    if (!record.authorized) throw new MailAccountsError('MAIL_ACCOUNT_NOT_AUTHORIZED');
    await this.deps.sync.request(actor.householdId, id);
    return toView(actor, record, true);
  }

  /** Who may manage the account may disconnect it (ADR-0055, amendment of 28/12/2026). Metadata retention is decided in the ADR. */
  async disconnect(actor: MailActor, id: string): Promise<MailAccountView> {
    const record = await this.loadReadable(actor, id);
    if (!canManageMailAccount(actor, toAccess(record))) {
      throw new MailAccountsError('MAIL_ACCOUNT_FORBIDDEN');
    }
    // Before the update, which erases the stored token. A provider failure never keeps the account
    // connected: the local tokens are erased anyway, and the adapter logs what happened.
    await this.deps.revokeAccess?.(actor.householdId, id).catch(() => undefined);
    const disconnectedAt = this.deps.now();
    await this.deps.repo.update(actor.householdId, id, { status: 'DISCONNECTED', disconnectedAt });
    await this.deps.audit.recordChange({
      action: 'MAIL_ACCOUNT_DISCONNECTED',
      householdId: actor.householdId,
      accountId: id,
      actorUserId: actor.userId ?? null,
      changedFields: ['status'],
      occurredAt: disconnectedAt,
    });
    return toView(actor, { ...record, status: 'DISCONNECTED', disconnectedAt, authorized: false }, false);
  }

  private async view(actor: MailActor, record: MailAccountRecord): Promise<MailAccountView> {
    return toView(actor, record, (await this.deps.sync.pendingAccountIds(actor.householdId)).has(record.id));
  }

  /** Loads an account the actor can read; anything else is reported as not found. */
  private async loadReadable(actor: MailActor, id: string): Promise<MailAccountRecord> {
    const record = await this.deps.repo.findById(actor.householdId, id);
    if (!record || !canReadMailAccount(actor, toAccess(record))) {
      throw new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');
    }
    return record;
  }
}

const isTitular = (actor: MailActor, record: MailAccountRecord): boolean =>
  actor.personId !== null && actor.personId === record.holderPersonId;
