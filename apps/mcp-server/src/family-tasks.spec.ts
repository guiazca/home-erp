/** The family tasks endpoint, with the official client against a fake API. Synthetic data only. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ErpAccessError, ErpUnauthorizedError, ErpUnavailableError, type ErpClient } from './erp-client';
import { createMcpHandler, type AuditLine } from './server';

const TOKEN = 'dummy-token-family-tasks-0000000000000000';
const ID = '0190a000-0000-7000-8000-0000000000aa';
const TASK = {
  id: ID,
  title: 'Tarefa sintética',
  status: 'PLANNED',
  createdAt: '2027-01-01T10:00:00.000Z',
  createdBy: 'Pessoa A',
  createdByAi: true,
  doneAt: null,
  doneBy: null,
  householdId: 'nunca-devolvido',
};
const DONE = { ...TASK, status: 'DONE', doneAt: '2027-01-02T10:00:00.000Z', doneBy: 'Pessoa B' };
const OAUTH = {
  resource: 'https://mcp.example.test/mcp',
  resourceMetadataUrl: 'https://mcp.example.test/.well-known/oauth-protected-resource',
  authorizationServer: 'https://api.example.test',
};

const erp = { get: vi.fn<ErpClient['get']>(), post: vi.fn<ErpClient['post']>() };
let audited: AuditLine[];
let server: Server;
let base: string;

beforeEach(async () => {
  audited = [];
  erp.get.mockReset().mockResolvedValue({ planned: [TASK], done: [DONE], olderDone: true });
  erp.post.mockReset().mockResolvedValue({ status: 'created', task: TASK });
  const handler = createMcpHandler({ erp, allowedOrigins: [], audit: (line) => audited.push(line), oauth: OAUTH });
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function connect(path = '/mcp/family-tasks'): Promise<Client> {
  const client = new Client({ name: 'synthetic-client', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(path, base), { requestInit: { headers: { authorization: `Bearer ${TOKEN}` } } }),
  );
  return client;
}

async function call(name: string, args: Record<string, unknown>) {
  const client = await connect();
  const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
  await client.close();
  return { text: result.content[0]!.text, isError: result.isError === true };
}

describe('family tasks endpoint (ADR-0065)', () => {
  it('announces only its three tools, and the general endpoint does not announce them', async () => {
    const names = async (path: string) => {
      const client = await connect(path);
      const { tools } = await client.listTools();
      await client.close();
      return tools.map((t) => t.name);
    };
    const tasks = await names('/mcp/family-tasks');
    expect(tasks).toEqual(['list_family_tasks', 'create_family_task', 'set_family_task_state']);
    expect((await names('/mcp')).filter((n) => tasks.includes(n))).toEqual([]);
  });

  it('lists the tasks with the allowed fields only, and says when older ones were left out', async () => {
    const { text } = await call('list_family_tasks', {});
    expect(JSON.parse(text)).toMatchObject({
      planned: [{ id: ID, title: 'Tarefa sintética', state: 'planeada' }],
      done: [{ state: 'feita', doneBy: 'Pessoa B' }],
      olderDone: true,
    });
    expect(text).not.toContain('nunca-devolvido');
    expect(erp.get).toHaveBeenLastCalledWith('/family-tasks', TOKEN, { done: 'recent' });
    await call('list_family_tasks', { includeOlderDone: true });
    expect(erp.get).toHaveBeenLastCalledWith('/family-tasks', TOKEN, { done: 'all' });
  });

  it('creates a task with the text only, and never writes the text in the audit', async () => {
    const { text } = await call('create_family_task', { title: ' Tarefa sintética ' });
    expect(erp.post).toHaveBeenCalledWith('/family-tasks', TOKEN, { title: 'Tarefa sintética' });
    expect(JSON.parse(text)).toMatchObject({ result: 'created', task: { id: ID, state: 'planeada' } });
    expect(JSON.stringify(audited)).not.toContain('sintética');
  });

  it('changes the state', async () => {
    erp.post.mockResolvedValue({ task: DONE });
    const { text } = await call('set_family_task_state', { id: ID, state: 'feita' });
    expect(erp.post).toHaveBeenCalledWith(`/family-tasks/${ID}/status`, TOKEN, { status: 'DONE' });
    expect(JSON.parse(text)).toMatchObject({ state: 'feita' });
  });

  it.each([
    [404, 'não existe'],
    [409, 'mesmo texto'],
  ])('explains a refused change (%i) instead of reporting a failure of the server', async (status, message) => {
    erp.post.mockRejectedValue(new ErpUnavailableError(`estado ${status}`, status));
    const result = await call('set_family_task_state', { id: ID, state: 'planeada' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(message);
  });

  it.each([new ErpUnauthorizedError(), new ErpAccessError()])(
    'answers 401 to a key the API refuses, before any tool is shown',
    async (error) => {
      erp.get.mockRejectedValue(error);
      const res = await fetch(`${base}/mcp/family-tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
      expect(res.status).toBe(401);
      expect(await res.text()).not.toContain('list_family_tasks');
      expect(res.headers.get('www-authenticate')).toBe('Bearer realm="home-erp-mcp"');
      expect(audited.at(-1)).toMatchObject({ event: 'mcp.refused', reason: 'token' });
    },
  );
});
