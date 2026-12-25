/**
 * Modules a person has hidden from their own menu. Presentation only: hiding a module
 * never removes access, and the server still decides what each role may read or write.
 * The web registry owns the module ids; the server accepts any well-formed id, so a new
 * module needs no server change.
 */
export const MODULE_ID_PATTERN = /^[a-z][a-z-]{0,39}$/;

export const MAX_HIDDEN_MODULES = 50;

/** Keeps the first occurrence of each id, in the order the person sent them. */
export function normalizeHiddenModules(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}
