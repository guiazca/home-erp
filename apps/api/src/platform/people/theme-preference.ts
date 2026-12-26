/**
 * The theme a person chose on their account: `auto`, `light`, `dark` or an installed theme id.
 * The server checks only the shape of the id. Which themes exist is decided by the installation
 * (the web falls back to the device's choice when the id is unknown), so an installed theme
 * needs no server change.
 */
export const THEME_PREFERENCE_PATTERN = /^(auto|[a-z][a-z0-9-]{0,39})$/;

export function isThemePreference(value: string): boolean {
  return THEME_PREFERENCE_PATTERN.test(value);
}
