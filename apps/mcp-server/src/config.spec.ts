import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('loadConfig', () => {
  it('defaults to the local API and to loopback only, on port 3333', () => {
    expect(loadConfig({})).toEqual({
      apiUrl: 'http://127.0.0.1:3000/api/v1',
      host: '127.0.0.1',
      port: 3333,
      allowedOrigins: [],
    });
  });

  it('refuses any host that is not loopback: the service is not exposed in this phase', () => {
    for (const host of ['0.0.0.0', '192.168.1.10', '::', 'example.com']) {
      expect(() => loadConfig({ MCP_HOST: host }), host).toThrow('loopback');
    }
    expect(loadConfig({ MCP_HOST: 'localhost' }).host).toBe('localhost');
  });

  it('reads an explicit API URL and a list of allowed origins', () => {
    const config = loadConfig({
      HOME_ERP_API_URL: 'http://127.0.0.1:4000/api/v1',
      MCP_ALLOWED_ORIGINS: 'https://a.example, https://b.example ',
      MCP_PORT: '4444',
    });
    expect(config).toMatchObject({
      apiUrl: 'http://127.0.0.1:4000/api/v1',
      port: 4444,
      allowedOrigins: ['https://a.example', 'https://b.example'],
    });
  });

  it('refuses a port that is not a number between 1 and 65535', () => {
    for (const port of ['0', '70000', 'abc', '3.5']) {
      expect(() => loadConfig({ MCP_PORT: port }), port).toThrow('MCP_PORT');
    }
  });
});
