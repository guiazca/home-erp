import type { CipherPort } from './session-vault';
import { decryptToken, encryptToken } from './token-cipher';

/**
 * Cipher of the credential vault, with the key the installation already has for secrets at rest
 * (ADR-0059). The variable keeps its first name, `MAIL_TOKEN_KEY`: renaming it would lock out the
 * accounts already linked. Null when the installation has no key, so the caller can refuse to store
 * a session. Error messages name the variable only, never its value.
 */
export function instanceCipherFromEnv(env: Record<string, string | undefined>): CipherPort | null {
  const encoded = env.MAIL_TOKEN_KEY?.trim() ?? '';
  if (encoded === '') return null;

  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('MAIL_TOKEN_KEY must be 32 bytes encoded in base64');

  return {
    encrypt: (plain, context) => encryptToken(plain, key, context),
    decrypt: (payload, context) => decryptToken(payload, key, context),
  };
}
