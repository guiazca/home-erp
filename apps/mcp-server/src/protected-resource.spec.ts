/**
 * Protected resource metadata (RFC 9728) and the 401 challenge that points the
 * client to it (ADR-0051). Synthetic values only.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMcpHandler, type HandlerOptions } from './server';
import type { ErpClient } from './erp-client';

const RESOURCE = 'https://mcp.example.test/mcp';
const METADATA_URL = 'https://mcp.example.test/.well-known/oauth-protected-resource';
const AUTH_SERVER = 'https://api.example.test';

const unusedErp = {} as ErpClient;

function handlerWith(oauth: HandlerOptions['oauth']) {
  return createMcpHandler({ erp: unusedErp, allowedOrigins: [], audit: () => undefined, oauth });
}

describe('protected resource metadata over HTTP', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const handler = handlerWith({
      resource: RESOURCE,
      authorizationServer: AUTH_SERVER,
      resourceMetadataUrl: METADATA_URL,
    });
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('publishes the resource, its authorization server and the read scope, without any credential', async () => {
    const res = await fetch(`${base}/.well-known/oauth-protected-resource`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      resource: RESOURCE,
      authorization_servers: [AUTH_SERVER],
      scopes_supported: ['home-erp:read'],
      bearer_methods_supported: ['header'],
    });
  });

  it('answers only GET on the metadata path', async () => {
    const res = await fetch(`${base}/.well-known/oauth-protected-resource`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(405);
  });

  it('challenges an unauthenticated POST to /mcp with a pointer to the metadata', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(401);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toContain('Bearer');
    expect(challenge).toContain(`resource_metadata="${METADATA_URL}"`);
    expect(challenge).toContain('scope="home-erp:read"');
  });
});

describe('without OAuth configuration', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    const handler = handlerWith(undefined);
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('keeps the metadata path absent, so local clients see no change', async () => {
    const res = await fetch(`${base}/.well-known/oauth-protected-resource`);
    expect(res.status).toBe(404);
  });

  it('keeps the plain Bearer challenge without a metadata pointer', async () => {
    const res = await fetch(`${base}/mcp`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe('Bearer realm="home-erp-mcp"');
  });
});
