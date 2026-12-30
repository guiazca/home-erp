import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptToken, encryptToken } from './token-cipher';

/** Synthetic key and token only (ADR-0055, points 6 and 9). Never a real credential. */
const KEY = Buffer.alloc(32, 7);
const OTHER_KEY = Buffer.alloc(32, 9);
const TOKEN = 'synthetic-refresh-token-value';

describe('token-cipher (ADR-0055, point 3 and default 1)', () => {
  it('round-trips a token with the same key', () => {
    const payload = encryptToken(TOKEN, KEY);
    expect(decryptToken(payload, KEY)).toBe(TOKEN);
  });

  it('never leaves the plain token in the payload', () => {
    const payload = encryptToken(TOKEN, KEY);
    expect(payload).not.toContain(TOKEN);
    expect(payload.startsWith('v1:')).toBe(true);
  });

  it('uses a fresh IV for each encryption', () => {
    expect(encryptToken(TOKEN, KEY)).not.toBe(encryptToken(TOKEN, KEY));
  });

  it('rejects decryption with a different key', () => {
    const payload = encryptToken(TOKEN, KEY);
    expect(() => decryptToken(payload, OTHER_KEY)).toThrow();
  });

  it('rejects a tampered payload', () => {
    const payload = encryptToken(TOKEN, KEY);
    const parts = payload.split(':');
    const cipherBytes = Buffer.from(parts[3] ?? '', 'base64');
    cipherBytes[0] = (cipherBytes[0] ?? 0) ^ 0xff;
    parts[3] = cipherBytes.toString('base64');
    expect(() => decryptToken(parts.join(':'), KEY)).toThrow();
  });

  it('rejects a key that is not 32 bytes', () => {
    expect(() => encryptToken(TOKEN, randomBytes(16))).toThrow(/32 bytes/);
    expect(() => decryptToken('v1:a:b:c', randomBytes(16))).toThrow(/32 bytes/);
  });

  it('rejects an unknown payload version', () => {
    const payload = encryptToken(TOKEN, KEY).replace(/^v1:/, 'v9:');
    expect(() => decryptToken(payload, KEY)).toThrow(/version/);
  });

  it('decrypts only with the context it was encrypted for', () => {
    const payload = encryptToken(TOKEN, KEY, 'household-a');
    expect(decryptToken(payload, KEY, 'household-a')).toBe(TOKEN);
    expect(() => decryptToken(payload, KEY, 'household-b')).toThrow();
    expect(() => decryptToken(payload, KEY)).toThrow();
  });
});
