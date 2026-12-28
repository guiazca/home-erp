import { describe, expect, it } from 'vitest';
import type { CipherPort, SessionScope } from './session-vault';
import { createPrismaSessionVault, type CredentialVaultDelegate } from './prisma-session-vault';

const SCOPE: SessionScope = { householdId: 'household-a', service: 'epic', accountRef: 'epic-account-1' };

const cipher: CipherPort = {
  encrypt: (plain) => `enc:${Buffer.from(plain, 'utf8').toString('base64')}`,
  decrypt: (payload) => Buffer.from(payload.slice(4), 'base64').toString('utf8'),
};

/** In-memory fake of the Prisma delegate that honours the composite key used by the real client. */
function fakeDelegate() {
  const rows = new Map<string, { payloadCipher: string }>();
  const calls: Array<{ op: string; where: unknown }> = [];
  const key = (w: { householdId: string; service: string; accountRef: string }) => JSON.stringify([w.householdId, w.service, w.accountRef]);

  const delegate: CredentialVaultDelegate = {
    upsert(args) {
      calls.push({ op: 'upsert', where: args.where });
      const k = key(args.where.householdId_service_accountRef);
      rows.set(k, { payloadCipher: args.create.payloadCipher });
      return Promise.resolve(undefined);
    },
    findUnique(args) {
      calls.push({ op: 'findUnique', where: args.where });
      return Promise.resolve(rows.get(key(args.where.householdId_service_accountRef)) ?? null);
    },
    deleteMany(args) {
      calls.push({ op: 'deleteMany', where: args.where });
      rows.delete(key(args.where));
      return Promise.resolve({ count: 1 });
    },
  };

  return { delegate, rows, calls };
}

describe('prisma session vault', () => {
  it('saves and loads a session through the delegate and the cipher', async () => {
    const { delegate, rows } = fakeDelegate();
    const vault = createPrismaSessionVault(delegate, cipher);

    await vault.save(SCOPE, 'synthetic-session-value');

    expect(await vault.load(SCOPE)).toBe('synthetic-session-value');
    const [stored] = [...rows.values()];
    expect(stored?.payloadCipher).not.toContain('synthetic-session-value');
  });

  it('always queries with the full scope, including the household', async () => {
    const { delegate, calls } = fakeDelegate();
    const vault = createPrismaSessionVault(delegate, cipher);

    await vault.save(SCOPE, 'x');
    await vault.load(SCOPE);

    for (const call of calls) {
      expect(call.where).toEqual({
        householdId_service_accountRef: { householdId: 'household-a', service: 'epic', accountRef: 'epic-account-1' },
      });
    }
  });

  it('returns null for another household (negative isolation test)', async () => {
    const { delegate } = fakeDelegate();
    const vault = createPrismaSessionVault(delegate, cipher);

    await vault.save(SCOPE, 'household-a-session');

    expect(await vault.load({ ...SCOPE, householdId: 'household-b' })).toBeNull();
  });

  it('returns null when nothing is stored, and removes without failing when already gone', async () => {
    const { delegate } = fakeDelegate();
    const vault = createPrismaSessionVault(delegate, cipher);

    expect(await vault.load(SCOPE)).toBeNull();
    await expect(vault.remove(SCOPE)).resolves.toBeUndefined();
  });

  it('removes a stored session', async () => {
    const { delegate } = fakeDelegate();
    const vault = createPrismaSessionVault(delegate, cipher);

    await vault.save(SCOPE, 'to-remove');
    await vault.remove(SCOPE);

    expect(await vault.load(SCOPE)).toBeNull();
  });

  it('rejects an empty session before touching the database', async () => {
    const { delegate, calls } = fakeDelegate();
    const vault = createPrismaSessionVault(delegate, cipher);

    await expect(vault.save(SCOPE, '')).rejects.toThrow(/empty/);
    expect(calls).toEqual([]);
  });
});
