import { createHash } from 'node:crypto';

/**
 * SHA-256 in hex. Used to store secrets (session, invitation and recovery tokens,
 * throttle keys) so the database and the logs never hold the value itself. The
 * inputs are random or server-side keys, so no salt is needed.
 */
export const sha256Hex = (value: string): string => createHash('sha256').update(value).digest('hex');
