import { describe, expect, it } from 'vitest';
import { isWebLink, lockInEndFromDuration } from './contracts';

describe('lockInEndFromDuration', () => {
  it('ends the day before the same day n months later', () => {
    expect(lockInEndFromDuration('2026-01-01', 12)).toBe('2026-12-31');
    expect(lockInEndFromDuration('2026-03-15', 6)).toBe('2026-09-14');
    expect(lockInEndFromDuration('2026-01-01', 24)).toBe('2027-12-31');
  });

  it('clamps to short months and crosses years and leap days', () => {
    expect(lockInEndFromDuration('2026-08-31', 6)).toBe('2027-02-27');
    expect(lockInEndFromDuration('2027-11-30', 3)).toBe('2028-02-28');
    expect(lockInEndFromDuration('2027-12-15', 6)).toBe('2028-06-14');
  });
});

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
