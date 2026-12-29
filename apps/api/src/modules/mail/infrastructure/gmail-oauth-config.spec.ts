import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { gmailOAuthConfigFromEnv } from './gmail-oauth-config';

const KEY_B64 = randomBytes(32).toString('base64');
const FULL = {
  GMAIL_OAUTH_CLIENT_ID: 'cliente-sintetico',
  GMAIL_OAUTH_CLIENT_SECRET: 'falso',
  GMAIL_OAUTH_REDIRECT_URI: 'https://api.exemplo.test/api/v1/mail/gmail/callback',
  MAIL_TOKEN_KEY: KEY_B64,
};

describe('gmailOAuthConfigFromEnv (ADR-0055, points 3 and 9)', () => {
  it('returns null when nothing is configured, so the routes stay off', () => {
    expect(gmailOAuthConfigFromEnv({})).toBeNull();
  });

  it('reads a complete configuration and decodes a 32-byte token key', () => {
    const config = gmailOAuthConfigFromEnv(FULL);
    expect(config).toEqual({
      clientId: 'cliente-sintetico',
      clientSecret: 'falso',
      redirectUri: 'https://api.exemplo.test/api/v1/mail/gmail/callback',
      tokenKey: Buffer.from(KEY_B64, 'base64'),
    });
  });

  it('fails closed when the configuration is partial, and names only the variables', () => {
    const { GMAIL_OAUTH_CLIENT_SECRET: _omitted, ...partial } = FULL;
    const message = (() => {
      try {
        gmailOAuthConfigFromEnv(partial);
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    })();
    expect(message).toContain('GMAIL_OAUTH_CLIENT_SECRET');
    expect(message).not.toContain('cliente-sintetico');
  });

  it.each([
    ['a key of the wrong size', randomBytes(16).toString('base64')],
    ['a key that is not base64 of 32 bytes', 'nao-e-chave'],
  ])('refuses %s', (_label, key) => {
    expect(() => gmailOAuthConfigFromEnv({ ...FULL, MAIL_TOKEN_KEY: key })).toThrow('MAIL_TOKEN_KEY');
  });

  it('refuses a redirect URI that is not https, unless it is loopback', () => {
    expect(() => gmailOAuthConfigFromEnv({ ...FULL, GMAIL_OAUTH_REDIRECT_URI: 'http://api.exemplo.test/cb' })).toThrow(
      'GMAIL_OAUTH_REDIRECT_URI',
    );
    expect(() => gmailOAuthConfigFromEnv({ ...FULL, GMAIL_OAUTH_REDIRECT_URI: 'http://localhost:3333/cb' })).not.toThrow();
  });

  it('keeps the routes off when the installation has only the generated token key', () => {
    expect(gmailOAuthConfigFromEnv({ MAIL_TOKEN_KEY: KEY_B64, GMAIL_OAUTH_CLIENT_ID: '' })).toBeNull();
  });
});
