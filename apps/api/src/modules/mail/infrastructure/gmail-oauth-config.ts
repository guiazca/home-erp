/**
 * Gmail OAuth settings read from the environment (ADR-0055, points 3 and 9). All four values are
 * required together. Without the client id and secret the Gmail routes stay off, even when the
 * installation already has a token key. A partial or malformed setting fails at start-up. Error messages name variables only, never their values.
 */
export interface GmailOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** 32-byte instance key for AES-256-GCM token encryption. */
  tokenKey: Buffer;
}

const NAMES = ['GMAIL_OAUTH_CLIENT_ID', 'GMAIL_OAUTH_CLIENT_SECRET', 'GMAIL_OAUTH_REDIRECT_URI', 'MAIL_TOKEN_KEY'] as const;

const isLoopback = (hostname: string): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);

export function gmailOAuthConfigFromEnv(env: Record<string, string | undefined>): GmailOAuthConfig | null {
  const values = NAMES.map((name) => env[name]?.trim() ?? '');
  const [id, secret, uri] = values;
  if (id === '' && secret === '' && uri === '') return null;

  const missing = NAMES.filter((_, i) => values[i] === '');
  if (missing.length > 0) {
    throw new Error(`Gmail OAuth configuration is incomplete: missing ${missing.join(', ')}`);
  }

  const [clientId, clientSecret, redirectUri, keyB64] = values as [string, string, string, string];

  let redirect: URL;
  try {
    redirect = new URL(redirectUri);
  } catch {
    throw new Error('GMAIL_OAUTH_REDIRECT_URI must be an absolute URL');
  }
  const schemeOk = redirect.protocol === 'https:' || (redirect.protocol === 'http:' && isLoopback(redirect.hostname));
  if (!schemeOk) throw new Error('GMAIL_OAUTH_REDIRECT_URI must be https, or http for loopback');

  const tokenKey = Buffer.from(keyB64, 'base64');
  if (tokenKey.length !== 32) throw new Error('MAIL_TOKEN_KEY must be 32 bytes encoded in base64');

  return { clientId, clientSecret, redirectUri, tokenKey };
}
