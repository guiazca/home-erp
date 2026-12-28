/**
 * Keeps external store sessions encrypted at rest (ADR-0059, option A).
 *
 * Sessions are scoped by household, service and account. A lookup always needs the full
 * scope, so one household can never read another household's session. The cipher is
 * injected, so this file has no key handling and no logging of its own.
 *
 * This is the in-memory contract. A database-backed store can replace it later with the
 * same interface; that store is not part of this change.
 */

export interface SessionScope {
  householdId: string;
  service: string;
  accountRef: string;
}

export interface CipherPort {
  encrypt(plain: string): string;
  decrypt(payload: string): string;
}

export interface SessionVault {
  save(scope: SessionScope, session: string): void;
  load(scope: SessionScope): string | null;
  remove(scope: SessionScope): void;
}

const keyOf = (scope: SessionScope): string => JSON.stringify([scope.householdId, scope.service, scope.accountRef]);

export function createSessionVault(cipher: CipherPort): SessionVault {
  const records = new Map<string, string>();

  return {
    save(scope, session) {
      if (session.length === 0) {
        throw new Error('Session value must not be empty');
      }
      records.set(keyOf(scope), cipher.encrypt(session));
    },

    load(scope) {
      const payload = records.get(keyOf(scope));
      return payload === undefined ? null : cipher.decrypt(payload);
    },

    remove(scope) {
      records.delete(keyOf(scope));
    },
  };
}
