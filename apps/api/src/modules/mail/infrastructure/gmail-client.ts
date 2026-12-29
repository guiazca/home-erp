import { GmailAccessTokenService } from '../application/gmail-access-token.service';
import type { GmailTokenStore } from '../application/gmail-connection.ports';
import { createGmailOAuthPost } from './gmail-oauth-post';
import type { GmailOAuthConfig } from './gmail-oauth-config';
import { GmailMailProvider } from './gmail-mail-provider';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1';

/**
 * The one place that builds a Gmail adapter for an account. Without the Gmail settings, or for an
 * account of another provider, there is none. The access token is requested per call, so an expired
 * one is refreshed by the token service and never kept in the adapter.
 */
export class GmailClient {
  private readonly tokens: GmailAccessTokenService | null;

  constructor(
    config: GmailOAuthConfig | null,
    store: GmailTokenStore,
    private readonly fetchImpl: typeof fetch,
  ) {
    this.tokens =
      config &&
      new GmailAccessTokenService({
        tokens: store,
        now: () => new Date(),
        tokenKey: config.tokenKey,
        client: { clientId: config.clientId, clientSecret: config.clientSecret },
        post: createGmailOAuthPost(fetchImpl),
      });
  }

  /** False when the Gmail settings are absent: nothing can be connected or read. */
  get configured(): boolean {
    return this.tokens !== null;
  }

  providerFor(account: { provider: 'GMAIL' | 'OUTLOOK'; householdId: string; id: string }): GmailMailProvider | null {
    const tokens = this.tokens;
    if (tokens === null || account.provider !== 'GMAIL') return null;
    return new GmailMailProvider({
      fetch: this.fetchImpl,
      baseUrl: GMAIL_API_BASE,
      accessToken: () => tokens.accessTokenFor(account.householdId, account.id),
    });
  }
}
