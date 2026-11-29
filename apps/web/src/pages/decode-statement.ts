/** Shown when a statement file cannot be read as text without guessing. */
export const UNREADABLE_STATEMENT =
  'O ficheiro não foi lido: está em UTF-16 ou contém caracteres nulos. Guarde-o como CSV em UTF-8 e escolha-o outra vez.';

/**
 * Strict UTF-8, falling back to Windows-1252 (Bradesco and Banco do Brasil
 * exports). Returns null for UTF-16 and for any file containing NUL.
 */
export function decodeStatement(buffer: ArrayBuffer): string | null {
  const [first, second] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  // A UTF-16 byte order mark would otherwise be read as two Windows-1252 letters.
  if ((first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff)) return null;

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('windows-1252').decode(buffer);
  }
  // UTF-16 without a mark is valid UTF-8 when it is all ASCII; the NULs give it away.
  return text.includes('\u0000') ? null : text;
}
