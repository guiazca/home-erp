/**
 * Credential vault against a real PostgreSQL, with the real cipher. Synthetic data only.
 * Needs TEST_DATABASE_URL pointing at a disposable loopback database ending in "_it".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { instanceCipherFromEnv } from '../../src/platform/credentials/instance-cipher';
import { createPrismaSessionVault } from '../../src/platform/credentials/prisma-session-vault';
import { connect, makeHousehold } from './helpers';

const { prisma } = connect();
const cipher = instanceCipherFromEnv({ MAIL_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64') })!;
const vault = createPrismaSessionVault(prisma.credentialVaultEntry, cipher);
const SESSION = 'synthetic-session-value';

let a: string;
let b: string;
const scope = (householdId: string) => ({ householdId, service: 'epic', accountRef: 'synthetic-account' });

beforeAll(async () => {
  a = (await makeHousehold(prisma, 'Vault-A')).householdId;
  b = (await makeHousehold(prisma, 'Vault-B')).householdId;
});

afterAll(async () => {
  await prisma.household.deleteMany({ where: { id: { in: [a, b] } } });
});

describe('credential vault (PostgreSQL)', () => {
  it('stores the session encrypted and gives it back to its household only', async () => {
    await vault.save(scope(a), SESSION);

    const row = await prisma.credentialVaultEntry.findFirstOrThrow({ where: { householdId: a } });
    expect(row.payloadCipher).not.toContain(SESSION);
    expect(await vault.load(scope(a))).toBe(SESSION);
    expect(await vault.load(scope(b))).toBeNull();
  });

  it('does not decrypt a row copied to another household', async () => {
    await vault.save(scope(a), SESSION);
    const { payloadCipher } = await prisma.credentialVaultEntry.findFirstOrThrow({ where: { householdId: a } });
    await prisma.credentialVaultEntry.create({ data: { ...scope(b), payloadCipher } });

    await expect(vault.load(scope(b))).rejects.toThrow();
  });

  it('keeps one session per account and forgets it when removed', async () => {
    await vault.save(scope(a), SESSION);
    await vault.save(scope(a), 'synthetic-newer');
    expect(await prisma.credentialVaultEntry.count({ where: { householdId: a } })).toBe(1);
    expect(await vault.load(scope(a))).toBe('synthetic-newer');

    await vault.remove(scope(a));
    expect(await vault.load(scope(a))).toBeNull();
  });
});
