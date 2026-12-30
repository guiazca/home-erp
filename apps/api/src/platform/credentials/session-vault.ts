/**
 * Keeps external store sessions encrypted at rest (ADR-0059, option A).
 *
 * Sessions are scoped by household, service and account. A lookup always needs the full
 * scope, so one household can never read another household's session. The cipher is
 * injected, so this file has no key handling and no logging of its own.
 *
 * This is the in-memory contract; `prisma-session-vault.ts` is the one backed by the database.
 */

export interface SessionScope {
  householdId: string;
  service: string;
  accountRef: string;
}

/** `context` identifies the owner of the session; a payload must not decrypt under another one. */
export interface CipherPort {
  encrypt(plain: string, context: string): string;
  decrypt(payload: string, context: string): string;
}

export interface SessionVault {
  save(scope: SessionScope, session: string): void;
  load(scope: SessionScope): string | null;
  remove(scope: SessionScope): void;
}

export const sessionContext = (scope: SessionScope): string => JSON.stringify([scope.householdId, scope.service, scope.accountRef]);

export function createSessionVault(cipher: CipherPort): SessionVault {
  const records = new Map<string, string>();

  return {
    save(scope, session) {
      if (session.length === 0) {
        throw new Error('Session value must not be empty');
      }
      records.set(sessionContext(scope), cipher.encrypt(session, sessionContext(scope)));
    },

    load(scope) {
      const payload = records.get(sessionContext(scope));
      return payload === undefined ? null : cipher.decrypt(payload, sessionContext(scope));
    },

    remove(scope) {
      records.delete(sessionContext(scope));
    },
  };
}
