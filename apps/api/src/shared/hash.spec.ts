import { describe, expect, it } from 'vitest';
import { sha256Hex } from './hash';

describe('sha256Hex', () => {
  it('returns the standard SHA-256 hex digest, so stored hashes stay valid', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('is deterministic and differs for different input', () => {
    expect(sha256Hex('token-a')).toBe(sha256Hex('token-a'));
    expect(sha256Hex('token-a')).not.toBe(sha256Hex('token-b'));
  });
});
