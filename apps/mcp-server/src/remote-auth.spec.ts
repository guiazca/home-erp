/**
 * A rejected token on the remote endpoint must be an HTTP 401 with the challenge,
 * so ChatGPT and Claude refresh or re-authorize; a tool error is not enough (ADR-0051).
 * Synthetic data only.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ErpUnauthorizedError, type ErpClient } from './erp-client';
import { createMcpHandler, type AuditLine } from './server';

const METADATA = 'https://mcp.example.test/.well-known/oauth-protected-resource';
const OAUTH = { resource: 'https://mcp.example.test/mcp', resourceMetadataUrl: METADATA, authorizationServer: 'https://api.example.test' };
const INIT = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } },
});

function serve(erp: ErpClient, audit: (line: AuditLine) => void, oauth: typeof OAUTH | undefined) {
  const handler = createMcpHandler({ erp, allowedOrigins: [], audit, oauth });
  return createServer((req, res) => void handler(req, res));
}

describe('expired or revoked token on the remote endpoint', () => {
  let server: Server;
  let base: string;
  let erpGet: ReturnType<typeof vi.fn>;
  let audited: AuditLine[];

  beforeAll(async () => {
    erpGet = vi.fn(() => Promise.reject(new ErpUnauthorizedError()));
    audited = [];
    server = serve({ get: erpGet } as unknown as ErpClient, (line) => audited.push(line), OAUTH);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('answers 401 with the challenge when the API refuses the token', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer expired-token-0000000000000000000000',
      },
      body: INIT,
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${METADATA}", scope="home-erp:read"`);
    expect(audited.at(-1)).toMatchObject({ event: 'mcp.refused', reason: 'token' });
    expect(JSON.stringify(audited)).not.toContain('expired-token');
  });
});

describe('without OAuth, the check is not made and the behaviour is unchanged', () => {
  it('does not probe the API before the MCP transport', async () => {
    const get = vi.fn(() => Promise.reject(new ErpUnauthorizedError()));
    const server = serve({ get } as unknown as ErpClient, () => undefined, undefined);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const res = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: 'Bearer some-token-000000000000000000000000',
        },
        body: INIT,
      });
      expect(get).not.toHaveBeenCalled();
      // The transport answers the initialise request itself; no 401 challenge and no server error.
      expect(res.status).toBe(200);
      expect(res.headers.get('www-authenticate')).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
