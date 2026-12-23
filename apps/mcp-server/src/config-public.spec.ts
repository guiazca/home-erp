/**
 * Optional public URL for remote MCP clients (ADR-0051). Without it the service
 * behaves exactly as before: loopback, Bearer only, no metadata.
 */
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('loadConfig with a public URL', () => {
  it('stays without OAuth when no public URL is set', () => {
    expect(loadConfig({}).oauth).toBeUndefined();
  });

  it('derives the resource, the metadata URL and the authorization server', () => {
    const config = loadConfig({
      MCP_PUBLIC_URL: 'https://mcp.example.test',
      MCP_AUTHORIZATION_SERVER: 'https://api.example.test',
    });
    expect(config.oauth).toEqual({
      resource: 'https://mcp.example.test/mcp',
      resourceMetadataUrl: 'https://mcp.example.test/.well-known/oauth-protected-resource',
      authorizationServer: 'https://api.example.test',
    });
  });

  it('accepts a trailing slash on the public URL', () => {
    const config = loadConfig({
      MCP_PUBLIC_URL: 'https://mcp.example.test/',
      MCP_AUTHORIZATION_SERVER: 'https://api.example.test',
    });
    expect(config.oauth?.resource).toBe('https://mcp.example.test/mcp');
  });

  it('refuses a public URL that is not https (loopback http is allowed for local tests)', () => {
    expect(() => loadConfig({ MCP_PUBLIC_URL: 'http://mcp.example.test', MCP_AUTHORIZATION_SERVER: 'https://api.example.test' })).toThrow(
      /MCP_PUBLIC_URL/,
    );
  });

  it('refuses a public URL with a path, query or fragment: it must name an origin', () => {
    for (const value of ['https://mcp.example.test/mcp', 'https://mcp.example.test/?a=1', 'https://mcp.example.test/#x']) {
      expect(() => loadConfig({ MCP_PUBLIC_URL: value, MCP_AUTHORIZATION_SERVER: 'https://api.example.test' })).toThrow(/MCP_PUBLIC_URL/);
    }
  });

  it('requires an https authorization server when a public URL is set', () => {
    expect(() => loadConfig({ MCP_PUBLIC_URL: 'https://mcp.example.test' })).toThrow(/MCP_AUTHORIZATION_SERVER/);
    expect(() => loadConfig({ MCP_PUBLIC_URL: 'https://mcp.example.test', MCP_AUTHORIZATION_SERVER: 'http://api.example.test' })).toThrow(
      /MCP_AUTHORIZATION_SERVER/,
    );
  });
});
