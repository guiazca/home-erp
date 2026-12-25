/**
 * Pure OAuth rules for remote MCP clients (ADR-0051): PKCE S256, the redirect
 * allow-list, the single read scope and the lifetimes. Synthetic values only.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ACCESS_TOKEN_TTL_MS,
  AUTHORIZATION_CODE_TTL_MS,
  READ_SCOPE,
  REFRESH_TOKEN_TTL_MS,
  isAllowedRedirectUri,
  isValidCodeChallenge,
  isValidCodeVerifier,
  pkceS256Matches,
  resolveScope,
} from './oauth-rules';

const VERIFIER = 'A'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

describe('PKCE S256', () => {
  it('accepts the verifier whose SHA-256 is the challenge', () => {
    expect(pkceS256Matches(VERIFIER, CHALLENGE)).toBe(true);
  });

  it('refuses any other verifier', () => {
    expect(pkceS256Matches('B'.repeat(43), CHALLENGE)).toBe(false);
  });

  it('accepts only verifiers and challenges of the RFC 7636 shape', () => {
    expect(isValidCodeVerifier('A'.repeat(42))).toBe(false);
    expect(isValidCodeVerifier('A'.repeat(43))).toBe(true);
    expect(isValidCodeVerifier('A'.repeat(128))).toBe(true);
    expect(isValidCodeVerifier('A'.repeat(43) + '!')).toBe(false);
    expect(isValidCodeChallenge(CHALLENGE)).toBe(true);
    expect(isValidCodeChallenge('short')).toBe(false);
  });
});

describe('redirect URI allow-list', () => {
  it('accepts the ChatGPT and Claude callbacks', () => {
    expect(isAllowedRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect')).toBe(true);
    expect(isAllowedRedirectUri('https://chatgpt.com/connector/oauth/abc_DEF-123')).toBe(true);
    expect(isAllowedRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isAllowedRedirectUri('https://claude.com/api/mcp/auth_callback')).toBe(true);
  });

  it('accepts the loopback callback used by the MCP Inspector, on any port', () => {
    expect(isAllowedRedirectUri('http://localhost:6274/oauth/callback')).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1:9999/oauth/callback')).toBe(true);
  });

  it('refuses any other host, scheme, path or a callback with query or fragment', () => {
    for (const uri of [
      'https://evil.example.test/callback',
      'https://chatgpt.com.evil.example.test/connector/oauth/abc',
      'http://chatgpt.com/connector/oauth/abc',
      'https://chatgpt.com/connector/oauth/abc/../../x',
      'https://chatgpt.com/connector/oauth/',
      'https://claude.ai/api/mcp/auth_callback?next=x',
      'https://claude.ai/api/mcp/auth_callback#x',
      'http://localhost:6274/other',
      'http://example.test:6274/oauth/callback',
      'not a url',
    ]) {
      expect(isAllowedRedirectUri(uri), uri).toBe(false);
    }
  });
});

describe('redirect exceptions registered in ADR-0051 (D-11)', () => {
  it('accepts the ChatGPT connector path only with an id, and no query or fragment', () => {
    expect(isAllowedRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect?x=1')).toBe(false);
    expect(isAllowedRedirectUri('https://chatgpt.com/connector/oauth/abc#x')).toBe(false);
    expect(isAllowedRedirectUri('https://chatgpt.com/connector/oauth/abc?x=1')).toBe(false);
  });

  it('accepts the loopback callback only over http, on localhost or 127.0.0.1, at /oauth/callback', () => {
    expect(isAllowedRedirectUri('https://localhost:6274/oauth/callback')).toBe(false);
    expect(isAllowedRedirectUri('http://[::1]:6274/oauth/callback')).toBe(false);
    expect(isAllowedRedirectUri('http://127.0.0.2:6274/oauth/callback')).toBe(false);
    expect(isAllowedRedirectUri('http://localhost:6274/oauth/callback/')).toBe(false);
  });

  it('refuses a loopback callback with a query, a fragment or user information', () => {
    expect(isAllowedRedirectUri('http://localhost:6274/oauth/callback?code=x')).toBe(false);
    expect(isAllowedRedirectUri('http://localhost:6274/oauth/callback#x')).toBe(false);
    expect(isAllowedRedirectUri('http://user:pass@localhost:6274/oauth/callback')).toBe(false);
  });
});

describe('scope and lifetimes', () => {
  it('grants only the read scope, and defaults to it', () => {
    expect(resolveScope(undefined)).toBe(READ_SCOPE);
    expect(resolveScope('')).toBe(READ_SCOPE);
    expect(resolveScope('home-erp:read')).toBe(READ_SCOPE);
    expect(resolveScope('home-erp:read home-erp:write')).toBeNull();
    expect(resolveScope('admin')).toBeNull();
  });

  it('keeps access tokens short-lived and the code to one minute', () => {
    expect(ACCESS_TOKEN_TTL_MS).toBe(60 * 60 * 1000);
    expect(AUTHORIZATION_CODE_TTL_MS).toBe(60 * 1000);
    expect(REFRESH_TOKEN_TTL_MS).toBe(90 * 24 * 60 * 60 * 1000);
  });
});
