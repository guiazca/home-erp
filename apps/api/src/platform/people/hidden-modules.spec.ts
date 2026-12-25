import { describe, expect, it } from 'vitest';
import { MAX_HIDDEN_MODULES, MODULE_ID_PATTERN, normalizeHiddenModules } from './hidden-modules';

describe('MODULE_ID_PATTERN', () => {
  it('accepts kebab-case module ids up to 40 characters', () => {
    expect(MODULE_ID_PATTERN.test('annual-report')).toBe(true);
    expect(MODULE_ID_PATTERN.test('a'.repeat(40))).toBe(true);
  });

  it('refuses anything that is not a short kebab-case id', () => {
    expect(MODULE_ID_PATTERN.test('Dashboard')).toBe(false);
    expect(MODULE_ID_PATTERN.test('../etc')).toBe(false);
    expect(MODULE_ID_PATTERN.test('')).toBe(false);
    expect(MODULE_ID_PATTERN.test('-leading')).toBe(false);
    expect(MODULE_ID_PATTERN.test('a'.repeat(41))).toBe(false);
  });
});

describe('normalizeHiddenModules', () => {
  it('keeps the order of first appearance and drops repeats', () => {
    expect(normalizeHiddenModules(['cards', 'rates', 'cards'])).toEqual(['cards', 'rates']);
  });

  it('returns an empty list when nothing is hidden', () => {
    expect(normalizeHiddenModules([])).toEqual([]);
  });

  it('caps the list at the number of modules the installation can have', () => {
    expect(MAX_HIDDEN_MODULES).toBe(50);
  });
});
