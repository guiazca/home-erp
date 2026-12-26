import 'reflect-metadata';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { isThemePreference, THEME_PREFERENCE_PATTERN } from './theme-preference';
import { PreferencesDto } from './people.controller';

// The account keeps the theme the person picked. The server only checks the shape of the id:
// which themes exist is decided by the installation, and the web falls back to the device choice.
describe('theme preference', () => {
  it.each(['auto', 'light', 'dark', 'alto-contraste', 'tema2'])('accepts %s', (id) => {
    expect(isThemePreference(id)).toBe(true);
  });

  it.each(['', 'Dark', '../etc', 'a b', '-x', '1tema', 'x'.repeat(41), 'tema_x', '<script>'])('rejects %j', (id) => {
    expect(isThemePreference(id)).toBe(false);
  });

  it('is the same shape the web uses for installed theme ids', () => {
    expect(THEME_PREFERENCE_PATTERN.test('alto-contraste')).toBe(true);
  });

  it('the profile DTO refuses a malformed theme and accepts an absent or valid one', () => {
    const errorsFor = (theme: unknown) => {
      const dto = Object.assign(new PreferencesDto(), theme === undefined ? {} : { theme });
      return validateSync(dto).length;
    };
    expect(errorsFor(undefined)).toBe(0);
    expect(errorsFor(null)).toBe(0);
    expect(errorsFor('dark')).toBe(0);
    expect(errorsFor('Dark!')).toBeGreaterThan(0);
    expect(errorsFor(42)).toBeGreaterThan(0);
  });
});
