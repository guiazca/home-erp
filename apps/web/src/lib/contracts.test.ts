import { describe, expect, it } from 'vitest';
import { endsWithin, isWebLink } from './contracts';

describe('endsWithin (the contract ends in the next N days, both ends included)', () => {
  it('includes today and the last day of the window, and nothing beyond it', () => {
    expect(endsWithin('2026-12-23', '2026-12-23', 7)).toBe(true); // today
    expect(endsWithin('2026-12-30', '2026-12-23', 7)).toBe(true); // exactly 7 days later
    expect(endsWithin('2026-12-31', '2026-12-23', 7)).toBe(false); // 8 days later
  });

  it('never includes a date already past', () => {
    expect(endsWithin('2026-12-22', '2026-12-23', 7)).toBe(false);
    expect(endsWithin('2026-01-01', '2026-12-23', 365)).toBe(false);
  });

  it('counts whole days across a month and a year boundary', () => {
    expect(endsWithin('2027-01-05', '2026-12-28', 8)).toBe(true);
    expect(endsWithin('2027-01-05', '2026-12-28', 7)).toBe(false);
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
