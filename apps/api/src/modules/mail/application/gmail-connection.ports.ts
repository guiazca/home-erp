/**
 * Ports of the Gmail connection flow (ADR-0055, points 3 and 9). Every call is scoped by householdId.
 * Tokens reach these ports only encrypted: the service never hands plain tokens to a store.
 */

export interface PendingGmailAuthorization {
  state: string;
  codeVerifier: string;
  householdId: string;
  holderPersonId: string;
  accountId: string;
  expiresAt: Date;
}

export interface PendingGmailAuthorizationStore {
  save(pending: PendingGmailAuthorization): Promise<void>;
  get(state: string): Promise<PendingGmailAuthorization | null>;
  delete(state: string): Promise<void>;
}

export interface StoredGmailTokens {
  accessCipher: string;
  refreshCipher: string;
  expiresAt: Date;
}

export interface GmailTokenStore {
  save(householdId: string, accountId: string, tokens: StoredGmailTokens): Promise<void>;
  /** Null when the account has no stored tokens in this household. */
  load(householdId: string, accountId: string): Promise<StoredGmailTokens | null>;
}
