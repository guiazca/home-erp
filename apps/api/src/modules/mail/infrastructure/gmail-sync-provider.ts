import type { SyncAccount } from '../application/mail-sync';
import type { GmailAccessTokenService } from '../application/gmail-access-token.service';
import type { MailProvider } from '../domain/mail-provider';
import { GmailMailProvider, type FetchLike } from './gmail-mail-provider';

export interface GmailSyncProviderDeps {
  tokens: Pick<GmailAccessTokenService, 'accessTokenFor'>;
  fetch: FetchLike;
  /** API base, for example https://gmail.googleapis.com/gmail/v1 . */
  baseUrl: string;
}

/**
 * Builds the provider a sync job reads through. Only Gmail accounts get one; other providers get
 * null until their adapter exists. The access token is requested per read, so an expired token is
 * refreshed by the token service and never stored in the provider.
 */
export const gmailProviderFor =
  (deps: GmailSyncProviderDeps) =>
  (account: SyncAccount): MailProvider | null => {
    if (account.provider !== 'GMAIL') return null;
    return new GmailMailProvider({
      fetch: deps.fetch,
      baseUrl: deps.baseUrl,
      accessToken: () => deps.tokens.accessTokenFor(account.householdId, account.id),
    });
  };
