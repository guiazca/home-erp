import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Encrypts OAuth tokens at rest (ADR-0055, point 3 and default 1): AES-256-GCM from node:crypto,
 * a fresh 12-byte IV per call, key supplied by the instance (never stored in the database).
 * Payload format: `v1:<iv>:<tag>:<ciphertext>`, each part base64. Pure: no I/O, no logging.
 *
 * `context` names who the secret belongs to. It is authenticated, not stored: a payload copied to
 * another owner's row does not decrypt there.
 */

const VERSION = 'v1';
const KEY_BYTES = 32;
const IV_BYTES = 12;

const assertKey = (key: Buffer): void => {
  if (key.length !== KEY_BYTES) {
    throw new Error(`Token encryption key must be ${KEY_BYTES} bytes`);
  }
};

export const encryptToken = (plainToken: string, key: Buffer, context = ''): string => {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (context) cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plainToken, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
};

export const decryptToken = (payload: string, key: Buffer, context = ''): string => {
  assertKey(key);
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error(`Unsupported token payload version`);
  }
  const [, ivB64 = '', tagB64 = '', cipherB64 = ''] = parts;
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  if (context) decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(cipherB64, 'base64')), decipher.final()]).toString('utf8');
};
