/** Where failed attempts are kept so that a restart does not forget them. */
export interface FailureRecord {
  id: string;
  /** Hash of address and account; null once a success cleared the account. */
  accountKey: string | null;
  /** Hash of the address. The row keeps counting for it after `accountKey` is cleared. */
  addressKey: string;
  failedAt: Date;
}

export interface FailureStore {
  add(record: FailureRecord): Promise<void>;
  remove(id: string): Promise<void>;
  forgetAccount(accountKey: string): Promise<void>;
  /** Oldest first. */
  since(date: Date): Promise<FailureRecord[]>;
}

export const FAILURE_STORE = Symbol('FAILURE_STORE');

/** Keeps nothing: only for unit tests of the limits themselves. */
export const NO_PERSISTENCE: FailureStore = {
  add: () => Promise.resolve(),
  remove: () => Promise.resolve(),
  forgetAccount: () => Promise.resolve(),
  since: () => Promise.resolve([]),
};
