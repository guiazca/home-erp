/**
 * Database-backed session vault (ADR-0059, option A). Same rules as the in-memory vault:
 * sessions are encrypted before they are written, and every query carries the full scope,
 * household included, so one household can never read another household's session.
 *
 * Async because the database is. The delegate is the Prisma client's
 * `credentialVaultEntry` model, typed here as a minimal subset so this file needs no
 * generated client to be tested.
 */

import { sessionContext, type CipherPort, type SessionScope } from './session-vault';

export interface CredentialVaultKey {
  householdId: string;
  service: string;
  accountRef: string;
}

export interface CredentialVaultDelegate {
  upsert(args: {
    where: { householdId_service_accountRef: CredentialVaultKey };
    create: CredentialVaultKey & { payloadCipher: string };
    update: { payloadCipher: string };
  }): Promise<unknown>;
  findUnique(args: { where: { householdId_service_accountRef: CredentialVaultKey } }): Promise<{ payloadCipher: string } | null>;
  deleteMany(args: { where: CredentialVaultKey }): Promise<unknown>;
}

export interface PrismaSessionVault {
  save(scope: SessionScope, session: string): Promise<void>;
  load(scope: SessionScope): Promise<string | null>;
  remove(scope: SessionScope): Promise<void>;
}

export function createPrismaSessionVault(delegate: CredentialVaultDelegate, cipher: CipherPort): PrismaSessionVault {
  return {
    async save(scope, session) {
      if (session.length === 0) {
        throw new Error('Session value must not be empty');
      }
      const payloadCipher = cipher.encrypt(session, sessionContext(scope));
      const key = { householdId: scope.householdId, service: scope.service, accountRef: scope.accountRef };
      await delegate.upsert({
        where: { householdId_service_accountRef: key },
        create: { ...key, payloadCipher },
        update: { payloadCipher },
      });
    },

    async load(scope) {
      const row = await delegate.findUnique({
        where: {
          householdId_service_accountRef: {
            householdId: scope.householdId,
            service: scope.service,
            accountRef: scope.accountRef,
          },
        },
      });
      return row === null ? null : cipher.decrypt(row.payloadCipher, sessionContext(scope));
    },

    async remove(scope) {
      await delegate.deleteMany({
        where: { householdId: scope.householdId, service: scope.service, accountRef: scope.accountRef },
      });
    },
  };
}
