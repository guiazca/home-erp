import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The `errors` catalog of the API (ADR-0036, opção B): the Portuguese text of each
 * stable `messageCode` lives only in packages/i18n, never in the code.
 *
 * Two places, in this order:
 * - `dist/catalog/errors.json`: merged at build time by scripts/copy-catalog.mjs.
 *   This is what the production image ships (it does not contain packages/i18n).
 * - packages/i18n/locales/pt-PT: when running from src (dev and tests).
 *
 * Neither present means a broken build: loading then throws, so the API does not start.
 */
const MERGED = join(__dirname, '..', 'catalog', 'errors.json');
const SOURCE_DIR = join(__dirname, '..', '..', '..', '..', 'packages', 'i18n', 'locales', 'pt-PT');

function loadCatalog(): Record<string, string> {
  if (existsSync(MERGED)) return JSON.parse(readFileSync(MERGED, 'utf8')) as Record<string, string>;
  const catalog: Record<string, string> = {};
  for (const name of readdirSync(SOURCE_DIR)) {
    if (!/^errors.*\.json$/.test(name)) continue;
    Object.assign(catalog, JSON.parse(readFileSync(join(SOURCE_DIR, name), 'utf8')));
  }
  return catalog;
}

const catalog = loadCatalog();

/**
 * Text of a catalog code, with `{{name}}` placeholders filled from `params`.
 * Undefined when the code has no text, so the caller keeps its fallback.
 */
export function errorText(code: string, params: Record<string, string | number> = {}): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(catalog, code)) return undefined;
  return catalog[code]!.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

/**
 * Catalog text of a code, with its values, or the code itself when the catalog has
 * none: a literal in the code would break ADR-0036, and a missing key must stay
 * visible in review.
 */
export function textOrCode(code: string, params: Record<string, string | number> = {}): string {
  return errorText(code, params) ?? code;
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
