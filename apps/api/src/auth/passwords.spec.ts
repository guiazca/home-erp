import { describe, expect, it } from 'vitest';
import { ARGON2_OPTIONS, CURRENT_HASH_VERSION, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords';

describe('password storage', () => {
  it('stores the password with argon2id, never in clear', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain('correct horse battery');
  });

  it('verifies the right password and refuses any other', async () => {
    const hash = await hashPassword('correct horse battery');
    await expect(verifyPassword(hash, 'correct horse battery')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'correct horse batter')).resolves.toBe(false);
    await expect(verifyPassword(hash, '')).resolves.toBe(false);
  });

  it('refuses instead of throwing when the stored hash is not a valid hash', async () => {
    await expect(verifyPassword('not-a-hash', 'anything')).resolves.toBe(false);
  });

  it('keeps the policy constants the stored hashes depend on', () => {
    expect(ARGON2_OPTIONS).toMatchObject({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
    expect(CURRENT_HASH_VERSION).toBe(1);
    expect(MIN_PASSWORD_LENGTH).toBe(12);
  });
});
