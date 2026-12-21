import type { HttpException } from '@nestjs/common';
import { errorText } from '../http/error-catalog';

/**
 * A message of the import preview as data: a catalog code and its values. The
 * text lives only in packages/i18n (ADR-0036), so the API never builds a sentence
 * for the person; the web renders `catalogText(code, params)`.
 */
export type ReasonParams = Record<string, string | number>;

export type Reason = {
  code: string;
  params?: ReasonParams;
};

export function reason(code: string, params?: ReasonParams): Reason {
  return params ? { code, params } : { code };
}

/** The Portuguese text of a reason, from the catalog. Only for the API's own use (tests, exceptions). */
export function reasonText(value: Reason): string {
  return errorText(value.code, value.params) ?? value.code;
}

/** What is stored on a line: the JSON of its reason. */
export function storeReason(value: Reason): string {
  return JSON.stringify(value);
}

/**
 * Reads what was stored on a line. Reasons stored before codes existed are plain
 * Portuguese text: they keep their text under a legacy code, so nothing is lost.
 */
export function readStoredReason(stored: string | null): Reason | null {
  if (stored === null) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed === 'object' && parsed !== null && typeof (parsed as Reason).code === 'string') {
      return parsed as Reason;
    }
  } catch {
    // Not JSON: a legacy text, handled below.
  }
  return reason('IMPORT_LEGACY_REASON', { text: stored });
}

/**
 * The reason of a refused line: the messageCode the refusal was thrown with, and
 * its values. A refusal without one keeps a generic reason.
 */
export function reasonOfRefusal(error: HttpException): Reason {
  const body: unknown = error.getResponse();
  if (typeof body === 'object' && body !== null && 'messageCode' in body) {
    const { messageCode, messageParams } = body as { messageCode: string; messageParams?: ReasonParams };
    return reason(messageCode, messageParams);
  }
  return reason('IMPORT_REFUSAL_UNKNOWN');
}

/**
 * A reason as the API answers it: the code, its values, and the text the catalog
 * gives them. The text is for consumers that show or log it; the code stays the
 * contract. Stored reasons never carry the text (it would freeze the language).
 */
export type ReasonWithText = Reason & { text: string };

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Adds `text` to every reason inside a response. A reason is a plain object whose
 * only keys are `code` and `params`; other objects and values pass through as they are.
 */
export function withTexts<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => withTexts(item)) as T;
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value);
  if (typeof value.code === 'string' && keys.every((k) => k === 'code' || k === 'params')) {
    const plain = value as unknown as Reason;
    return { ...plain, text: reasonText(plain) } as T;
  }
  return Object.fromEntries(keys.map((k) => [k, withTexts(value[k])])) as T;
}
