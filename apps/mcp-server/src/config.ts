/**
 * Runtime configuration from the environment. The process always listens on
 * loopback. A public URL (ADR-0051) is reached through a TLS reverse proxy or
 * tunnel that the owner chooses; this code does not open a public port.
 */
export interface OAuthConfig {
  /** The MCP endpoint's canonical URL, sent by clients as the `resource` parameter. */
  resource: string;
  /** Where the protected resource metadata is published (RFC 9728). */
  resourceMetadataUrl: string;
  /** The authorization server that issues tokens for this resource (ADR-0051). */
  authorizationServer: string;
}

export interface McpConfig {
  apiUrl: string;
  host: string;
  port: number;
  allowedOrigins: string[];
  /** Set only when a public URL is configured (ADR-0051). Absent: loopback, Bearer only. */
  oauth?: OAuthConfig;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function publicOrigin(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('MCP_PUBLIC_URL tem de ser um URL absoluto https (só a origem, sem caminho).');
  }
  const bareOrigin = (parsed.pathname === '/' || parsed.pathname === '') && !parsed.search && !parsed.hash;
  if (parsed.protocol !== 'https:' || !bareOrigin) {
    throw new Error('MCP_PUBLIC_URL tem de ser um URL https só com a origem, sem caminho, query ou fragmento.');
  }
  return parsed;
}

function loadOAuth(env: NodeJS.ProcessEnv): OAuthConfig | undefined {
  if (!env.MCP_PUBLIC_URL) return undefined;
  const origin = publicOrigin(env.MCP_PUBLIC_URL);

  let authorizationServer: URL | undefined;
  try {
    authorizationServer = env.MCP_AUTHORIZATION_SERVER ? new URL(env.MCP_AUTHORIZATION_SERVER) : undefined;
  } catch {
    authorizationServer = undefined;
  }
  if (!authorizationServer || authorizationServer.protocol !== 'https:' || authorizationServer.search || authorizationServer.hash) {
    throw new Error('MCP_AUTHORIZATION_SERVER tem de ser um URL https, sem query nem fragmento, quando MCP_PUBLIC_URL está definido.');
  }
  // The issuer keeps its path (e.g. a realm): only the trailing slash is dropped.
  const issuer = `${authorizationServer.origin}${authorizationServer.pathname.replace(/\/+$/, '')}`;

  const base = origin.origin;
  return {
    resource: `${base}/mcp`,
    resourceMetadataUrl: `${base}/.well-known/oauth-protected-resource`,
    authorizationServer: issuer,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv): McpConfig {
  const host = env.MCP_HOST ?? '127.0.0.1';
  if (!LOOPBACK.has(host)) {
    throw new Error('MCP_HOST tem de ser um endereço de loopback (127.0.0.1, localhost ou ::1). O serviço não se expõe nesta fase.');
  }

  const rawPort = env.MCP_PORT ?? '3333';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('MCP_PORT tem de ser um número entre 1 e 65535.');
  }

  const apiUrl = env.HOME_ERP_API_URL ?? 'http://127.0.0.1:3000/api/v1';
  // The user's token travels in every request: plain http is allowed only to this machine.
  let parsed: URL;
  try {
    parsed = new URL(apiUrl);
  } catch {
    throw new Error('HOME_ERP_API_URL tem de ser um URL absoluto http ou https.');
  }
  const loopback = LOOPBACK.has(parsed.hostname.replace(/^\[|\]$/g, ''));
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    throw new Error('HOME_ERP_API_URL em http só é aceite para loopback (127.0.0.1, localhost ou ::1); use https.');
  }

  const oauth = loadOAuth(env);

  return {
    apiUrl,
    host,
    port,
    allowedOrigins: (env.MCP_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    ...(oauth ? { oauth } : {}),
  };
}
