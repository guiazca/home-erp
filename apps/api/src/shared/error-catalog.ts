import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The `errors` catalog of the API (ADR-0036; installation language in ADR-0048):
 * the text of each stable `messageCode` lives only in packages/i18n, never in the code.
 *
 * The installation language is ONE value for the process, not per request (no
 * AsyncLocalStorage). It is set at boot from `APP_LOCALE` (the boot texts), then from
 * the database once read, and again whenever the owner changes it. A text built after
 * a change uses the new language; a text already stored elsewhere does not change.
 *
 * The catalogs are the same files the web reads: packages/i18n/locales/<locale>/errors*.json.
 * The production image ships that folder too (deploy/Dockerfile.api), so there is no copy
 * step and no second copy of the texts.
 */
export const DEFAULT_LOCALE = 'pt-PT';

export interface LocaleRegistry {
  /** Locales with a complete catalog: the only ones an installation may take. */
  readonly supported: readonly string[];
  catalogOf(locale: string): Record<string, string>;
}

// From src and from dist alike: both sit four levels below the repository root.
const LOCALES_DIR = join(__dirname, '..', '..', '..', '..', 'packages', 'i18n', 'locales');

/**
 * Reads the errors files of one locale. A code defined twice, in any two files, is an error:
 * the last one would win silently otherwise.
 */
export function loadErrorsCatalog(dir: string): Record<string, string> {
  const catalog: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    if (!/^errors.*\.json$/.test(name)) continue;
    const part = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, string>;
    for (const code of Object.keys(part)) {
      if (code in catalog) throw new Error(`duplicate messageCode in the catalog: ${code} (${name})`);
    }
    Object.assign(catalog, part);
  }
  return catalog;
}

function loadFileCatalog(locale: string): Record<string, string> {
  return loadErrorsCatalog(join(LOCALES_DIR, locale));
}

/**
 * Only pt-PT has a complete catalog today. A second language is added here, to the
 * web catalog, together: the folder is shared, so adding a locale there is enough for both.
 */
function fileRegistry(): LocaleRegistry {
  const loaded = new Map<string, Record<string, string>>();
  return {
    supported: [DEFAULT_LOCALE],
    catalogOf(locale) {
      let catalog = loaded.get(locale);
      if (!catalog) {
        catalog = loadFileCatalog(locale);
        loaded.set(locale, catalog);
      }
      return catalog;
    },
  };
}

let registry: LocaleRegistry = fileRegistry();
let active: string = DEFAULT_LOCALE;

export function supportedLocales(): readonly string[] {
  return registry.supported;
}

export function isSupportedLocale(value: unknown): value is string {
  return typeof value === 'string' && registry.supported.includes(value);
}

/** The installation language every text built from now on uses. */
export function activeLocale(): string {
  return active;
}

/** Sets the installation language. Callers validate the value first: this one refuses an unknown one. */
export function setActiveLocale(locale: string): void {
  if (!isSupportedLocale(locale)) throw new Error('unsupported installation locale');
  active = locale;
}

function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

/**
 * Text of a catalog code in a given locale, with `{{name}}` placeholders filled from
 * `params`. Undefined when the code has no text, so the caller keeps its fallback.
 */
export function errorTextIn(locale: string, code: string, params: Record<string, string | number> = {}): string | undefined {
  const catalog = registry.catalogOf(locale);
  if (!Object.prototype.hasOwnProperty.call(catalog, code)) return undefined;
  return fill(catalog[code]!, params);
}

/** Text of a catalog code in the installation language. */
export function errorText(code: string, params: Record<string, string | number> = {}): string | undefined {
  return errorTextIn(active, code, params);
}

/**
 * Catalog text of a code, or the code itself when the catalog has none: a literal in
 * the code would break ADR-0036, and a missing key must stay visible in review.
 */
export function textOrCode(code: string, params?: Record<string, string | number>): string {
  return errorText(code, params) ?? code;
}

/** Same as textOrCode, in an explicit locale. Used only for the boot texts, before the database is read. */
export function textOrCodeIn(locale: string, code: string, params?: Record<string, string | number>): string {
  return errorTextIn(locale, code, params) ?? code;
}

/**
 * The text of a refusal as the person reads it: the catalog text of its messageCode
 * (with its values) when it has one, otherwise the exception's own message.
 */
export function refusalMessage(error: { message: string; getResponse?: () => unknown }): string {
  const body = error.getResponse?.();
  if (typeof body === 'object' && body !== null && 'messageCode' in body) {
    const { messageCode, messageParams } = body as {
      messageCode: string;
      messageParams?: Record<string, string | number>;
    };
    return errorText(messageCode, messageParams) ?? messageCode;
  }
  return error.message;
}

/**
 * Test seam: replaces the catalogs (in memory) and returns to the default language.
 * Without an argument, restores the files. Not used by the application.
 */
export function useLocaleRegistryForTesting(next?: LocaleRegistry): void {
  registry = next ?? fileRegistry();
  active = DEFAULT_LOCALE;
}
