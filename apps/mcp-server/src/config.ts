/**
 * Runtime configuration from the environment. Loopback only: the service is not
 * exposed externally in this phase (issue #65, ADR-0032).
 */
export interface McpConfig {
  apiUrl: string;
  host: string;
  port: number;
  allowedOrigins: string[];
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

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

  return {
    apiUrl: env.HOME_ERP_API_URL ?? 'http://127.0.0.1:3000/api/v1',
    host,
    port,
    allowedOrigins: (env.MCP_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  };
}
