import { describe, expect, it } from 'vitest';
import { isWebLink } from './contracts';

describe('isWebLink', () => {
  it('accepts only http and https', () => {
    expect(isWebLink('https://paperless.example.test/documents/1')).toBe(true);
    expect(isWebLink('http://nas.local/contrato.pdf')).toBe(true);
    expect(isWebLink('javascript:alert(1)')).toBe(false);
    expect(isWebLink('file:///Users/x/contrato.pdf')).toBe(false);
    expect(isWebLink('/Volumes/NAS/contrato.pdf')).toBe(false);
    expect(isWebLink('')).toBe(false);
    expect(isWebLink(null)).toBe(false);
  });
});
