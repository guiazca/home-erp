/**
 * HTTP endpoint for MCP clients (Streamable HTTP, stateless).
 *
 * Every request carries its own credential (`Authorization: Bearer`, an API
 * read-only token from ADR-0034). A fresh MCP server is built per request and
 * bound to that token, so one client's session can never reach another's data.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  ErpAccessError,
  ErpBadRequestError,
  ErpRejectedError,
  ErpUnauthorizedError,
  ErpUnavailableError,
  type ErpClient,
} from './erp-client';
import type { OAuthConfig } from './config';
import { FAMILY_TASKS_API_PATH, FAMILY_TASK_TOOLS } from './family-task-tools';
import { TOOLS, type ToolDefinition } from './tools';

export interface AuditLine {
  ts: string;
  event: 'mcp.tool' | 'mcp.refused';
  outcome: 'ok' | 'error' | 'refused';
  tool?: string;
  reason?: string;
  /** Names of the arguments only, never their values. */
  argumentNames?: string[];
  rows?: number;
  durationMs?: number;
}

export interface HandlerOptions {
  erp: ErpClient;
  /** Exact `Origin` values a browser may send. Empty: no browser origin is accepted. */
  allowedOrigins: string[];
  audit: (line: AuditLine) => void;
  /** Present only with a public URL (ADR-0051): publishes the metadata and points 401s to it. */
  oauth?: OAuthConfig;
}

const PATH = '/mcp';
/** Only the family tasks (ADR-0065), so a proxy can publish this path and nothing else. */
const FAMILY_TASKS_PATH = '/mcp/family-tasks';
const METADATA_PATH = '/.well-known/oauth-protected-resource';
const READ_SCOPE = 'home-erp:read';
const MAX_BODY_BYTES = 256 * 1024;
const GENERIC_FAILURE = 'Erro interno do servidor MCP.';

export function createMcpHandler(options: HandlerOptions) {
  const { erp, allowedOrigins, audit, oauth } = options;

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');

    // Public metadata (RFC 9728): no credential and no Origin check, it carries no data.
    if (url.pathname === METADATA_PATH && oauth) {
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET');
        return sendJson(res, 405, { error: 'Use GET.' });
      }
      return sendJson(res, 200, {
        resource: oauth.resource,
        authorization_servers: [oauth.authorizationServer],
        scopes_supported: [READ_SCOPE],
        bearer_methods_supported: ['header'],
      });
    }

    const familyTasks = url.pathname === FAMILY_TASKS_PATH;
    if (url.pathname !== PATH && !familyTasks) return sendJson(res, 404, { error: 'Não encontrado.' });

    const origin = req.headers.origin;
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      audit({ ts: now(), event: 'mcp.refused', outcome: 'refused', reason: 'origin' });
      return sendJson(res, 403, { error: 'Origem não permitida.' });
    }

    // Stateless: no server-to-client stream and no session to end.
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      return sendJson(res, 405, { error: 'Use POST.' });
    }

    const token = bearerToken(req.headers.authorization);
    if (!token) {
      audit({ ts: now(), event: 'mcp.refused', outcome: 'refused', reason: 'credential' });
      res.setHeader(
        'www-authenticate',
        oauth && !familyTasks
          ? `Bearer resource_metadata="${oauth.resourceMetadataUrl}", scope="${READ_SCOPE}"`
          : 'Bearer realm="home-erp-mcp"',
      );
      return sendJson(res, 401, { error: 'Credencial necessária.' });
    }

    let body: unknown;
    try {
      body = await readJson(req);
    } catch (error) {
      const tooLarge = error instanceof RangeError;
      if (tooLarge) res.setHeader('connection', 'close');
      return sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? 'Pedido demasiado grande.' : 'JSON inválido.' });
    }

    // This path is meant to be reachable from outside: a key the API refuses gets no further.
    if (familyTasks) {
      try {
        await erp.get(FAMILY_TASKS_API_PATH, token);
      } catch (error) {
        if (error instanceof ErpAccessError) {
          audit({ ts: now(), event: 'mcp.refused', outcome: 'refused', reason: 'token' });
          res.setHeader('www-authenticate', 'Bearer realm="home-erp-mcp"');
          return sendJson(res, 401, { error: 'Credencial recusada.' });
        }
        // Any other failure is reported by the tool call itself.
      }
    }

    // With OAuth, a token the API no longer accepts is an HTTP 401 with the challenge, so the
    // client refreshes or re-authorizes. Without OAuth the behaviour stays as it was.
    if (oauth && !familyTasks) {
      try {
        await erp.get('/finance/accounts/totals', token);
      } catch (error) {
        if (error instanceof ErpUnauthorizedError) {
          audit({ ts: now(), event: 'mcp.refused', outcome: 'refused', reason: 'token' });
          res.setHeader('www-authenticate', `Bearer resource_metadata="${oauth.resourceMetadataUrl}", scope="${READ_SCOPE}"`);
          return sendJson(res, 401, { error: 'Credencial recusada.' });
        }
        // Any other failure is reported by the tool call itself, as before.
      }
    }

    const server = buildServer(erp, token, audit, familyTasks ? FAMILY_TASK_TOOLS : TOOLS);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  // A rejected promise here would end the whole process (the caller does not await it), so
  // any failure becomes a generic 500 for this request only.
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      await route(req, res);
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, { error: GENERIC_FAILURE });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };
}

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

/**
 * The SDK's generic `registerTool` is too deep for TypeScript to check against the
 * zod shapes of every tool at once. The SDK still validates the arguments at
 * runtime with each tool's schema; only the compile-time link is loosened here.
 */
type RegisterTool = (
  name: string,
  config: Record<string, unknown>,
  handler: (args: Record<string, unknown>) => Promise<ToolResult>,
) => unknown;

function buildServer(erp: ErpClient, token: string, audit: HandlerOptions['audit'], tools: ToolDefinition[]): McpServer {
  const server = new McpServer({ name: 'home-erp', version: '0.4.0-alpha.0' });
  const registerTool = server.registerTool.bind(server) as unknown as RegisterTool;
  for (const tool of tools) {
    registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.write
          ? { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
          : { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      },
      async (args) => {
        const started = Date.now();
        const argumentNames = Object.keys(args ?? {}).sort();
        try {
          const data = await tool.run(erp, token, args ?? {});
          const rows = countRows(data);
          audit({ ts: now(), event: 'mcp.tool', outcome: 'ok', tool: tool.name, argumentNames, rows, durationMs: Date.now() - started });
          return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
        } catch (error) {
          const reason =
            error instanceof ErpAccessError
              ? 'access'
              : error instanceof ErpRejectedError
                ? 'rejected'
                : error instanceof ErpBadRequestError
                  ? 'bad-request'
                  : error instanceof ErpUnavailableError
                    ? 'unavailable'
                    : 'internal';
          audit({
            ts: now(),
            event: 'mcp.tool',
            outcome: 'error',
            tool: tool.name,
            reason,
            argumentNames,
            durationMs: Date.now() - started,
          });
          const known =
            error instanceof ErpAccessError ||
            error instanceof ErpRejectedError ||
            error instanceof ErpBadRequestError ||
            error instanceof ErpUnavailableError;
          const message = known ? error.message : GENERIC_FAILURE;
          return { isError: true, content: [{ type: 'text' as const, text: message }] };
        }
      },
    );
  }
  return server;
}

function countRows(data: unknown): number | undefined {
  if (Array.isArray(data)) return data.length;
  if (typeof data === 'object' && data !== null) {
    const items = (data as Record<string, unknown>).items ?? (data as Record<string, unknown>).accounts;
    if (Array.isArray(items)) return items.length;
  }
  return undefined;
}

function bearerToken(header: string | undefined): string | undefined {
  const match = typeof header === 'string' ? /^Bearer (\S+)$/.exec(header) : null;
  return match?.[1];
}

function now(): string {
  return new Date().toISOString();
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        // Destroying the socket here reset the connection before the client could read the 413
        // (senior review L06-05). The rest of the body is discarded and the answer is sent instead.
        reject(new RangeError('too large'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new SyntaxError('invalid json'));
      }
    });
    req.on('error', reject);
  });
}
