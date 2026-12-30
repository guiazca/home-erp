import { encryptToken } from '../../../platform/credentials/token-cipher';
import { buildGmailAuthorizationUrl, createOAuthState, createPkcePair, exchangeGmailCode, type OAuthPost } from '../domain/gmail-oauth';
import type { MailActor } from '../domain/mail-access';
import type { MailAccountAuditPort, MailAccountRecord, MailAccountsRepository, MailSyncRequests } from './mail-accounts.ports';
import type { GmailTokenStore, PendingGmailAuthorizationStore } from './gmail-connection.ports';
import { MailAccountsError } from './mail-accounts.service';

/** Authorization must finish within this window (ADR-0055, point 3). */
const PENDING_TTL_MS = 10 * 60 * 1000;

export interface GmailClientConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GmailConnectionDeps {
  accounts: MailAccountsRepository;
  pending: PendingGmailAuthorizationStore;
  tokens: GmailTokenStore;
  /** The first read starts as soon as the mailbox is authorized. */
  sync: Pick<MailSyncRequests, 'request'>;
  audit: MailAccountAuditPort;
  now: () => Date;
  /** 32-byte instance key from the platform, never from the database (ADR-0055, point 9). */
  tokenKey: Buffer;
  client: GmailClientConfig;
  /** Injected HTTP POST. Tests pass a fake provider; no real Google endpoint is reached from tests. */
  post: OAuthPost;
}

export interface GmailConnectionResult {
  id: string;
  status: 'CONNECTED';
  tokenExpiresAt: string;
}

/**
 * Gmail OAuth connection for one mail account (ADR-0055, point 3). Only the titular starts and
 * completes it. The state is single-use, bound to the household and the holder, and expires.
 * Tokens are encrypted before they reach the store. Errors carry stable codes, never provider text.
 */
export class GmailConnectionService {
  constructor(private readonly deps: GmailConnectionDeps) {}

  /** Returns the provider URL the titular must open. Nothing is read from the mailbox here. */
  async start(actor: MailActor, accountId: string): Promise<{ authorizationUrl: string }> {
    const account = await this.loadHeldAccount(actor, accountId);
    const pkce = createPkcePair();
    const state = createOAuthState();

    await this.deps.pending.save({
      state,
      codeVerifier: pkce.verifier,
      householdId: actor.householdId,
      holderPersonId: account.holderPersonId,
      accountId: account.id,
      expiresAt: new Date(this.deps.now().getTime() + PENDING_TTL_MS),
    });

    const authorizationUrl = buildGmailAuthorizationUrl({
      clientId: this.deps.client.clientId,
      redirectUri: this.deps.client.redirectUri,
      state,
      codeChallenge: pkce.challenge,
    });
    return { authorizationUrl };
  }

  /** Completes the flow for the titular who started it. The state is consumed only on success. */
  async complete(actor: MailActor, input: { state: string; code: string }): Promise<GmailConnectionResult> {
    const pending = await this.deps.pending.get(input.state);
    const now = this.deps.now();
    const matches =
      pending !== null &&
      pending.householdId === actor.householdId &&
      actor.personId !== null &&
      pending.holderPersonId === actor.personId &&
      pending.expiresAt.getTime() > now.getTime();
    if (!pending || !matches) throw new MailAccountsError('MAIL_OAUTH_STATE_INVALID');

    const account = await this.loadHeldAccount(actor, pending.accountId);

    let tokens;
    try {
      tokens = await exchangeGmailCode(
        {
          code: input.code,
          codeVerifier: pending.codeVerifier,
          clientId: this.deps.client.clientId,
          clientSecret: this.deps.client.clientSecret,
          redirectUri: this.deps.client.redirectUri,
        },
        this.deps.post,
      );
    } catch {
      throw new MailAccountsError('MAIL_OAUTH_EXCHANGE_FAILED');
    }

    const tokenExpiresAt = new Date(now.getTime() + tokens.expiresInSeconds * 1000);
    await this.deps.tokens.save(actor.householdId, account.id, {
      accessCipher: encryptToken(tokens.accessToken, this.deps.tokenKey),
      refreshCipher: encryptToken(tokens.refreshToken, this.deps.tokenKey),
      expiresAt: tokenExpiresAt,
    });
    await this.deps.pending.delete(input.state);
    await this.deps.audit.recordChange({
      action: 'MAIL_ACCOUNT_AUTHORIZED',
      householdId: actor.householdId,
      accountId: account.id,
      actorUserId: actor.userId ?? null,
      changedFields: ['authorization'],
      occurredAt: now,
    });
    await this.deps.sync.request(actor.householdId, account.id);

    return { id: account.id, status: 'CONNECTED', tokenExpiresAt: tokenExpiresAt.toISOString() };
  }

  /** Only the titular of a connected account, in the actor's household. Anything else is not found or forbidden. */
  private async loadHeldAccount(actor: MailActor, accountId: string): Promise<MailAccountRecord> {
    const account = await this.deps.accounts.findById(actor.householdId, accountId);
    if (!account) throw new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');
    const isTitular = actor.personId !== null && actor.personId === account.holderPersonId;
    if (!isTitular) throw new MailAccountsError('MAIL_ACCOUNT_FORBIDDEN');
    if (account.status !== 'CONNECTED' || account.provider !== 'GMAIL') {
      throw new MailAccountsError('MAIL_ACCOUNT_FORBIDDEN');
    }
    return account;
  }
}
