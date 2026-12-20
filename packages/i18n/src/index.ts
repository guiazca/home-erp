import settings from '../locales/pt-PT/settings.json';
import common from '../locales/pt-PT/common.json';
import rules from '../locales/pt-PT/rules.json';

/**
 * The application's user-facing texts. Keys are stable English identifiers;
 * values are European Portuguese (ADR-0036). A new language adds a folder under
 * `locales/` and an entry here; no consumer of a key changes.
 */
export const DEFAULT_LOCALE = 'pt-PT';
export const DEFAULT_NS = 'settings';

export const resources = {
  'pt-PT': {
    settings,
    common,
    rules,
  },
} as const;
