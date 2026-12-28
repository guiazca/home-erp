import { describe, expect, it } from 'vitest';
import { createSessionVault, type CipherPort, type SessionScope } from './session-vault';

/** Reversible fake cipher: wraps the text so the stored value is visibly not the plaintext. */
const fakeCipher = (): CipherPort & { encrypted: string[] } => {
  const encrypted: string[] = [];
  return {
    encrypted,
    encrypt(plain) {
      encrypted.push(plain);
      return `enc:${Buffer.from(plain, 'utf8').toString('base64')}`;
    },
    decrypt(payload) {
      if (!payload.startsWith('enc:')) throw new Error('bad payload');
      return Buffer.from(payload.slice(4), 'base64').toString('utf8');
    },
  };
};

const SCOPE: SessionScope = { householdId: 'household-a', service: 'epic', accountRef: 'epic-account-1' };

describe('session vault', () => {
  it('returns the saved session for the same scope', () => {
    const vault = createSessionVault(fakeCipher());

    vault.save(SCOPE, 'synthetic-session-value');

    expect(vault.load(SCOPE)).toBe('synthetic-session-value');
  });

  it('returns null when nothing was saved for the scope', () => {
    const vault = createSessionVault(fakeCipher());

    expect(vault.load(SCOPE)).toBeNull();
  });

  it('keeps the session only in encrypted form, through the cipher port', () => {
    const cipher = fakeCipher();
    const vault = createSessionVault(cipher);

    vault.save(SCOPE, 'synthetic-session-value');

    expect(cipher.encrypted).toEqual(['synthetic-session-value']);
  });

  it('overwrites the session when the same account is saved again', () => {
    const vault = createSessionVault(fakeCipher());

    vault.save(SCOPE, 'first');
    vault.save(SCOPE, 'second');

    expect(vault.load(SCOPE)).toBe('second');
  });

  it('never returns one household session to another household (negative isolation test)', () => {
    const vault = createSessionVault(fakeCipher());

    vault.save(SCOPE, 'household-a-session');

    expect(vault.load({ ...SCOPE, householdId: 'household-b' })).toBeNull();
  });

  it('keeps two accounts of the same service apart', () => {
    const vault = createSessionVault(fakeCipher());

    vault.save(SCOPE, 'account-1-session');
    vault.save({ ...SCOPE, accountRef: 'epic-account-2' }, 'account-2-session');

    expect(vault.load(SCOPE)).toBe('account-1-session');
    expect(vault.load({ ...SCOPE, accountRef: 'epic-account-2' })).toBe('account-2-session');
  });

  it('keeps two services of the same account apart', () => {
    const vault = createSessionVault(fakeCipher());

    vault.save(SCOPE, 'epic-session');

    expect(vault.load({ ...SCOPE, service: 'steam' })).toBeNull();
  });

  it('removes a session on request, so a later load finds nothing', () => {
    const vault = createSessionVault(fakeCipher());

    vault.save(SCOPE, 'to-remove');
    vault.remove(SCOPE);

    expect(vault.load(SCOPE)).toBeNull();
  });

  it('rejects an empty session value', () => {
    const vault = createSessionVault(fakeCipher());

    expect(() => vault.save(SCOPE, '')).toThrow(/empty/);
  });
});
