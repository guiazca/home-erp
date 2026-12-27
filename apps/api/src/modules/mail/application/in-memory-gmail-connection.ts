import type {
  GmailTokenStore,
  PendingGmailAuthorization,
  PendingGmailAuthorizationStore,
  StoredGmailTokens,
} from './gmail-connection.ports';

/** Test double for the pending authorizations. Same semantics as a row with a unique state. */
class InMemoryPendingStore implements PendingGmailAuthorizationStore {
  private readonly rows = new Map<string, PendingGmailAuthorization>();

  save(pending: PendingGmailAuthorization): Promise<void> {
    this.rows.set(pending.state, { ...pending });
    return Promise.resolve();
  }

  get(state: string): Promise<PendingGmailAuthorization | null> {
    const row = this.rows.get(state);
    return Promise.resolve(row ? { ...row } : null);
  }

  delete(state: string): Promise<void> {
    this.rows.delete(state);
    return Promise.resolve();
  }
}

/** Test double for the encrypted token store. `get` is a test helper, not part of the port. */
class InMemoryTokenStore implements GmailTokenStore {
  private readonly rows = new Map<string, StoredGmailTokens>();

  save(householdId: string, accountId: string, tokens: StoredGmailTokens): Promise<void> {
    this.rows.set(`${householdId}:${accountId}`, { ...tokens });
    return Promise.resolve();
  }

  load(householdId: string, accountId: string): Promise<StoredGmailTokens | null> {
    const row = this.rows.get(`${householdId}:${accountId}`);
    return Promise.resolve(row ? { ...row } : null);
  }

  get(householdId: string, accountId: string): StoredGmailTokens | undefined {
    return this.rows.get(`${householdId}:${accountId}`);
  }
}

export class InMemoryGmailConnectionStores {
  readonly pending = new InMemoryPendingStore();
  readonly tokens = new InMemoryTokenStore();
}
