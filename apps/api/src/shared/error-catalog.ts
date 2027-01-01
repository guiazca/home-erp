import { AsyncLocalStorage } from 'node:async_hooks';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The `errors` catalog of the API (ADR-0036; installation language in ADR-0048):
 * the text of each stable `messageCode` lives only in packages/i18n, never in the code.
 *
 * Each person has their own language (ADR-0064). Within a request, the text is built
 * in that person's language: the session guard sets it (`setRequestLocale`), and it
 * lives in AsyncLocalStorage, one store per request, so concurrent requests never share it.
 * Outside a request (jobs, boot) and for a person with no choice, the text uses the
 * installation language (ADR-0048): set at boot from `APP_LOCALE`, then from the database,
 * and again whenever the owner changes it. A text already stored elsewhere does not change.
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

/** Languages with a complete errors catalog (ADR-0064). Adding one means adding its folder and this entry. */
export const LOCALES_WITH_CATALOG: readonly string[] = ['pt-PT', 'pt-BR', 'en', 'es', 'pl'];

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
 * Only pt-PT, pt-BR, en, es and pl have a complete catalog today. A new language is added here and
 * as a folder in packages/i18n, and the web gets it from the same folder.
 */
function fileRegistry(): LocaleRegistry {
  const loaded = new Map<string, Record<string, string>>();
  return {
    supported: LOCALES_WITH_CATALOG,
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

/** The language chosen by the person of the current request, when they chose one. */
const requestLocale = new AsyncLocalStorage<{ locale?: string }>();

/** Runs `next` inside a fresh request scope. Installed once, before the routes. */
export function withRequestScope<T>(next: () => T): T {
  return requestLocale.run({}, next);
}

/** Sets the language of the person making the current request. Ignored outside a request or for an unknown value. */
export function setRequestLocale(locale: string): void {
  const store = requestLocale.getStore();
  if (store && isSupportedLocale(locale)) store.locale = locale;
}

export function supportedLocales(): readonly string[] {
  return registry.supported;
}

export function isSupportedLocale(value: unknown): value is string {
  return typeof value === 'string' && registry.supported.includes(value);
}

/** The language of the text being built now: the person's in a request, otherwise the installation's. */
export function activeLocale(): string {
  return requestLocale.getStore()?.locale ?? active;
}

/** The installation language (ADR-0048), whatever the current request. */
export function installationLocale(): string {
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

/** Text of a catalog code in the language of the current person (or the installation's). */
export function errorText(code: string, params: Record<string, string | number> = {}): string | undefined {
  return errorTextIn(activeLocale(), code, params);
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
