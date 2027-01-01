import { describe, expect, it } from 'vitest';
import { normalizeTaskTitle } from './task-title';

describe('normalizeTaskTitle', () => {
  it('tidies the spaces and ignores the case when comparing', () => {
    expect(normalizeTaskTitle('  Trocar   a Lâmpada ')).toEqual({ title: 'Trocar a Lâmpada', titleKey: 'trocar a lâmpada' });
  });

  it.each(['', '   ', 'x'.repeat(201), 'com\0nulo', 5, null, undefined])('refuses %j', (input) => {
    expect(normalizeTaskTitle(input)).toBeNull();
  });
});
