/**
 * Pure OAuth rules for remote MCP clients (ADR-0051). No I/O here, so every
 * rule is tested on its own.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const READ_SCOPE = 'home-erp:read';
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
export const AUTHORIZATION_CODE_TTL_MS = 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

const VERIFIER_SHAPE = /^[A-Za-z0-9._~-]{43,128}$/;
const CHALLENGE_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function isValidCodeVerifier(value: string): boolean {
  return VERIFIER_SHAPE.test(value);
}

export function isValidCodeChallenge(value: string): boolean {
  return CHALLENGE_SHAPE.test(value);
}

/** RFC 7636, method S256: BASE64URL(SHA256(verifier)) must equal the stored challenge. */
export function pkceS256Matches(verifier: string, challenge: string): boolean {
  if (!isValidCodeVerifier(verifier) || !isValidCodeChallenge(challenge)) return false;
  const computed = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}

const FIXED_REDIRECTS = new Set([
  'https://chatgpt.com/connector_platform_oauth_redirect',
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);

const CHATGPT_CONNECTOR = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]+$/;

/**
 * Exact redirect targets only. The MCP Inspector's loopback callback is allowed on
 * any port, and only at its own path; it still needs the PKCE verifier to redeem a code.
 */
export function isAllowedRedirectUri(raw: string): boolean {
  if (FIXED_REDIRECTS.has(raw) || CHATGPT_CONNECTOR.test(raw)) return true;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return (
    url.protocol === 'http:' &&
    loopback &&
    url.pathname === '/oauth/callback' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === ''
  );
}

/** Only the read scope exists. Missing scope means read. Anything else is refused. */
export function resolveScope(scope: string | undefined): string | null {
  const requested = (scope ?? '').split(' ').filter(Boolean);
  if (requested.length === 0) return READ_SCOPE;
  return requested.every((s) => s === READ_SCOPE) ? READ_SCOPE : null;
}
