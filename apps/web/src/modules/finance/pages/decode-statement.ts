import i18next from '../../../i18n';

/** Shown when a statement file cannot be read as text without guessing. Read on use: the language can change (ADR-0064). */
export const unreadableStatement = (): string => i18next.t('unreadableStatement', { ns: 'imports' });

/**
 * Strict UTF-8, falling back to Windows-1252 (Bradesco and Banco do Brasil
 * exports). Returns null for UTF-16 and for any file containing NUL.
 */
export type StatementEncoding = 'utf-8' | 'windows-1252';

/**
 * The text of a statement and the encoding it was read with. Windows-1252 is the
 * fallback for a file that is not UTF-8: the caller must say so, never hide it.
 */
export function readStatement(buffer: ArrayBuffer): { text: string; encoding: StatementEncoding } | null {
  const [first, second] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  // A UTF-16 byte order mark would otherwise be read as two Windows-1252 letters.
  if ((first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff)) return null;

  let text: string;
  let encoding: StatementEncoding;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    encoding = 'utf-8';
  } catch {
    text = new TextDecoder('windows-1252').decode(buffer);
    encoding = 'windows-1252';
  }
  // UTF-16 without a mark is valid UTF-8 when it is all ASCII; the NULs give it away.
  return text.includes('\u0000') ? null : { text, encoding };
}

export function decodeStatement(buffer: ArrayBuffer): string | null {
  return readStatement(buffer)?.text ?? null;
}

/** Base64 of the original bytes, to send them as they were read (IMP-021). */
export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** The most a statement file can weigh: its base64 must fit the 1 MB payload limit. */
export const MAX_STATEMENT_BYTES = 750_000;
