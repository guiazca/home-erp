import { describe, expect, it } from 'vitest';
import { instanceCipherFromEnv } from './instance-cipher';

const KEY = Buffer.alloc(32, 7).toString('base64');

describe('instanceCipherFromEnv', () => {
  it('has no cipher when the installation has no key', () => {
    expect(instanceCipherFromEnv({})).toBeNull();
    expect(instanceCipherFromEnv({ MAIL_TOKEN_KEY: ' ' })).toBeNull();
  });

  it('refuses a malformed key without showing it', () => {
    const key = Buffer.alloc(16, 7).toString('base64');
    expect(() => instanceCipherFromEnv({ MAIL_TOKEN_KEY: key })).toThrow(/^MAIL_TOKEN_KEY must be 32 bytes encoded in base64$/);
  });

  it('decrypts a session only for the owner it was encrypted for', () => {
    const cipher = instanceCipherFromEnv({ MAIL_TOKEN_KEY: KEY })!;
    const payload = cipher.encrypt('synthetic-session', 'owner-a');

    expect(payload).not.toContain('synthetic-session');
    expect(cipher.decrypt(payload, 'owner-a')).toBe('synthetic-session');
    expect(() => cipher.decrypt(payload, 'owner-b')).toThrow();
  });
});
