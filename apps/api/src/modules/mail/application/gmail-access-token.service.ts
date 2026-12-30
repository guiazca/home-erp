import { decryptToken, encryptToken } from '../../../platform/credentials/token-cipher';
import { GmailGrantRejectedError, refreshGmailAccessToken, type OAuthPost } from '../domain/gmail-oauth';
import type { GmailTokenStore } from './gmail-connection.ports';
import { MailAccountsError } from './mail-accounts.service';

/** A token closer to expiry than this is refreshed first, so a request never starts with a dead token. */
const EXPIRY_MARGIN_MS = 60 * 1000;

export interface GmailAccessTokenDeps {
  tokens: GmailTokenStore;
  now: () => Date;
  /** 32-byte instance key from the platform, never from the database (ADR-0055, point 9). */
  tokenKey: Buffer;
  client: { clientId: string; clientSecret: string };
  /** Injected HTTP POST. Tests pass a fake provider; no real Google endpoint is reached from tests. */
  post: OAuthPost;
}

/**
 * Returns a usable Gmail access token for one account in one household (ADR-0055, point 3).
 * Tokens are decrypted only here, in memory, and never logged. A refresh that fails leaves the
 * stored tokens unchanged and surfaces a stable code, never provider text.
 */
export class GmailAccessTokenService {
  constructor(private readonly deps: GmailAccessTokenDeps) {}

  async accessTokenFor(householdId: string, accountId: string): Promise<string> {
    const stored = await this.deps.tokens.load(householdId, accountId);
    if (!stored) throw new MailAccountsError('MAIL_ACCOUNT_NOT_FOUND');

    const now = this.deps.now();
    if (stored.expiresAt.getTime() - now.getTime() > EXPIRY_MARGIN_MS) {
      return this.decrypt(stored.accessCipher);
    }

    const refreshToken = this.decrypt(stored.refreshCipher);
    let refreshed;
    try {
      refreshed = await refreshGmailAccessToken(
        { refreshToken, clientId: this.deps.client.clientId, clientSecret: this.deps.client.clientSecret },
        this.deps.post,
      );
    } catch (error) {
      throw new MailAccountsError(error instanceof GmailGrantRejectedError ? 'MAIL_GMAIL_RECONNECT' : 'MAIL_OAUTH_EXCHANGE_FAILED');
    }

    const expiresAt = new Date(now.getTime() + refreshed.expiresInSeconds * 1000);
    await this.deps.tokens.save(householdId, accountId, {
      accessCipher: encryptToken(refreshed.accessToken, this.deps.tokenKey),
      refreshCipher: encryptToken(refreshed.refreshToken ?? refreshToken, this.deps.tokenKey),
      expiresAt,
    });
    return refreshed.accessToken;
  }

  /** A token that this instance key cannot open (new key, or a restored backup) is as good as no token. */
  private decrypt(cipher: string): string {
    try {
      return decryptToken(cipher, this.deps.tokenKey);
    } catch {
      throw new MailAccountsError('MAIL_GMAIL_RECONNECT');
    }
  }
}
